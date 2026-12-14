#!/usr/bin/env node
/**
 * End-to-End Backend Test against deployed Forge `development` environment.
 * Tests: seed/kickoff, locked rubric rejection, 3+ edits (cosmetic, material, salami),
 * SQL table rows, deduped Jira comments, and all 4 Rovo actions.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const url = fs.readFileSync(process.argv[2] || '/tmp/wt_notchcard.url', 'utf8').trim();
const issueKey = process.argv[3] || 'MC-62';

async function callDev(body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${txt.slice(0, 300)}`);
  return JSON.parse(txt);
}

const out = {};
const healthStart = await callDev({ op: 'health' });
out.usageBefore = healthStart.usage;

// 1. Seed & Kickoff on real Jira issue MC-62 (or reset-safe unique kickoff check)
out.kickoff = await callDev({
  op: 'kickoff',
  issueKey,
  campaignName: 'Q4 Holiday Brand Launch',
  agencyName: 'Studio North Creative',
  includedRounds: 3,
  authoredBy: 'brand-lead',
  fields: {
    objective: 'Increase holiday brand awareness across social channels.',
    audience: 'Urban young professionals aged 25-34.',
    deliverables: '3 static Instagram posts and 1 hero banner.',
    format_specs: '1080x1080px square PNG, max 2MB.',
    mandatory_copy: 'Offer valid while supplies last. Terms apply.',
    deadline: '2026-12-20',
  },
});

const rubricSnapshotId = out.kickoff.brief?.rubric_snapshot_id;

// 2. Verify rubric snapshot is read-only after kickoff
out.rubricLockTest = await callDev({
  op: 'update_rubric_test',
  rubricSnapshotId,
  rubricJson: { rubricVersion: '2.0.0', locked: false },
});

// 3. Edit 1 (COSMETIC): punctuation fix -> no notch, no Jira comment, 0 LLM calls
out.edit1_cosmetic = await callDev({
  op: 'submit_change',
  issueKey,
  postComment: true,
  updatedFields: {
    objective: 'Increase holiday brand awareness across social channels!',
  },
});

// 4. Edit 2 (Product Rule C — small <5% dimension shift, same aspect class: 1080x1080 -> 1080x1120 = 3.7%)
//    => NEEDS_HUMAN_REVIEW + real Jira comment posted, 0 LLM calls
out.edit2_smallShiftReview = await callDev({
  op: 'submit_change',
  issueKey,
  postComment: true,
  updatedFields: {
    format_specs: '1080x1120px PNG, max 2MB.',
  },
});

// 5. Edit 3 (MATERIAL): net-new video deliverable -> burns Round 1 + real Jira comment posted, 0 LLM calls
out.edit3_materialBurnR1 = await callDev({
  op: 'submit_change',
  issueKey,
  postComment: true,
  updatedFields: {
    deliverables: '3 static Instagram posts, 1 hero banner, and 1 30s TikTok video.',
  },
});

// 6. Idempotent replay of exact same material values -> no double burn, no duplicate comment
out.edit4_idempotentReplay = await callDev({
  op: 'submit_change',
  issueKey,
  postComment: true,
  updatedFields: {
    deliverables: '3 static Instagram posts, 1 hero banner, and 1 30s TikTok video.',
  },
});

// 7. Salami cumulative dimension attack vs R1 baseline (1080x1120px):
//    Hop 1: 1080x1120 -> 1080x1150 (2.68% < 5% -> NEEDS_HUMAN_REVIEW)
//    Hop 2: 1080x1150 -> 1080x1200 (step=4.35% < 5%, BUT cumulative vs 1080x1120 = 7.14% >= 5% -> MATERIAL salamiEscalated=true, burns R2!)
out.edit5_salamiHop1 = await callDev({
  op: 'submit_change',
  issueKey,
  postComment: false,
  updatedFields: {
    format_specs: '1080x1150px PNG, max 2MB.',
  },
});
out.edit6_salamiHop2 = await callDev({
  op: 'submit_change',
  issueKey,
  postComment: true,
  updatedFields: {
    format_specs: '1080x1200px PNG, max 2MB.',
  },
});

// 8. Check Forge SQL tables
out.sqlState = await callDev({ op: 'get_brief', issueKey });

// 9. Check ALL 4 Rovo actions against Forge SQL
out.rovo_roundsLeft = await callDev({ op: 'rovo_action', action: 'rounds-left', payload: { issueKey } });
out.rovo_whyBurnR1 = await callDev({ op: 'rovo_action', action: 'why-did-round-burn', payload: { issueKey, roundNumber: 1 } });
out.rovo_whyBurnR2 = await callDev({ op: 'rovo_action', action: 'why-did-round-burn', payload: { issueKey, roundNumber: 2 } });
out.rovo_whichBriefByVer = await callDev({
  op: 'rovo_action',
  action: 'which-brief-version-for-asset',
  payload: { issueKey, briefVersion: 1 },
});
out.rovo_whichBriefByTs = await callDev({
  op: 'rovo_action',
  action: 'which-brief-version-for-asset',
  payload: { issueKey, assetTimestamp: new Date().toISOString() },
});
out.rovo_materialityCheck = await callDev({
  op: 'rovo_action',
  action: 'materiality-check',
  payload: {
    field: 'deadline',
    oldText: '2026-12-20',
    newText: '2026-12-17',
  },
});

const healthEnd = await callDev({ op: 'health' });
out.usageAfter = healthEnd.usage;
out.e2eLlmCallsDelta = (out.usageAfter?.count || 0) - (out.usageBefore?.count || 0);

fs.writeFileSync(path.join(__dirname, 'e2e_backend_results.json'), JSON.stringify(out, null, 2));

console.log(JSON.stringify({
  issueKey,
  usageBefore: out.usageBefore,
  usageAfter: out.usageAfter,
  e2eLlmCallsDelta: out.e2eLlmCallsDelta,
  kickoff: { created: out.kickoff.created, alreadyExists: out.kickoff.alreadyExists },
  rubricLock: { ok: out.rubricLockTest.ok, code: out.rubricLockTest.code },
  edit1_cosmetic: { verdict: out.edit1_cosmetic.verdict, notchBurned: out.edit1_cosmetic.notchBurned, commentPosted: out.edit1_cosmetic.notification?.posted },
  edit2_smallShiftReview: { verdict: out.edit2_smallShiftReview.verdict, notchBurned: out.edit2_smallShiftReview.notchBurned, comment: out.edit2_smallShiftReview.notification },
  edit3_materialBurnR1: { verdict: out.edit3_materialBurnR1.verdict, roundBurned: out.edit3_materialBurnR1.roundBurned, comment: out.edit3_materialBurnR1.notification },
  edit4_idempotentReplay: { noChange: out.edit4_idempotentReplay.noChange, notchBurned: out.edit4_idempotentReplay.notchBurned, burnedRounds: out.edit4_idempotentReplay.burnedRounds },
  edit5_salamiHop1: { verdict: out.edit5_salamiHop1.verdict, salamiEscalated: out.edit5_salamiHop1.salamiEscalated, notchBurned: out.edit5_salamiHop1.notchBurned },
  edit6_salamiHop2: { verdict: out.edit6_salamiHop2.verdict, salamiEscalated: out.edit6_salamiHop2.salamiEscalated, roundBurned: out.edit6_salamiHop2.roundBurned, comment: out.edit6_salamiHop2.notification },
  sqlCounts: {
    versions: out.sqlState.state?.versions?.length,
    notches: out.sqlState.state?.notches?.length,
    classifications: out.sqlState.state?.recentClassifications?.length,
  },
  rovo: {
    roundsLeft: out.rovo_roundsLeft.summary,
    whyBurnR1: out.rovo_whyBurnR1.summary,
    whyBurnR2: out.rovo_whyBurnR2.summary,
    whichBriefByVer: out.rovo_whichBriefByVer.summary,
    whichBriefByTs: out.rovo_whichBriefByTs.summary,
    materialityCheck: { verdict: out.rovo_materialityCheck.verdict, llmCalled: out.rovo_materialityCheck.llmCalled },
  },
}, null, 2));
