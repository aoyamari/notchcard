#!/usr/bin/env node
/**
 * Resolver & Feature Tests for Build 2 (B Issue Panel + Human Review, C Global Page Seed/Reset + Break the Stamp + SQL Cache).
 * Runs live against deployed Forge `development` environment.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const url = fs.readFileSync(process.argv[2] || '/tmp/wt_notchcard.url', 'utf8').trim();
const demoIssue = process.argv[3] || 'MC-62';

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
const health0 = await callDev({ op: 'health' });
out.usageBefore = health0.usage;

// 1. Test C: Reset & Seed Demo (idempotency + Jira comment cleanup + per-version diffs check)
out.seedReset = await callDev({ op: 'seed_demo', issueKey: demoIssue, reset: true, postComment: true });
assert.equal(out.seedReset.ok, true);
assert.equal(out.seedReset.created, true);
assert.equal(out.seedReset.sampleEdits.length, 3);
assert.equal(out.seedReset.state.pendingHumanReview?.field, 'format_specs');
assert.ok(out.seedReset.state.versions[0].diffs.length >= 1, 'Brief version history must include per-version diffs');

// Idempotent second call must NOT re-create or burn extra rounds
out.seedIdempotent = await callDev({ op: 'seed_demo', issueKey: demoIssue, reset: false });
assert.equal(out.seedIdempotent.alreadyExists, true);
assert.equal(out.seedIdempotent.state.brief.burned_rounds, 1);
assert.ok(out.seedIdempotent.message.includes('Demo ready'), 'Already-seeded demo must show Demo ready status');

// 2. Test B: Human Review "Accept as cosmetic" on pending NEEDS_HUMAN_REVIEW change-set
const pendingCsId = out.seedReset.state.pendingHumanReview.changeSetId;
out.humanAcceptCosmetic = await callDev({
  op: 'resolve_review',
  issueKey: demoIssue,
  changeSetId: pendingCsId,
  decision: 'COSMETIC',
  resolvedBy: 'brand-director',
  postComment: true,
});
assert.equal(out.humanAcceptCosmetic.ok, true);
assert.equal(out.humanAcceptCosmetic.verdict, 'COSMETIC');
assert.equal(out.humanAcceptCosmetic.notchBurned, false);

// 3. Trigger another small <5% shift vs R1 baseline (1080x1080 -> 1080x1110 = 2.78%) and resolve via "Confirm material" -> burns Round 2 + Jira comment!
out.smallShift2 = await callDev({
  op: 'submit_change',
  issueKey: demoIssue,
  postComment: false,
  updatedFields: { format_specs: '1080x1110px square PNG, max 2MB.' },
});
assert.equal(out.smallShift2.verdict, 'NEEDS_HUMAN_REVIEW');

out.humanConfirmMaterial = await callDev({
  op: 'resolve_review',
  issueKey: demoIssue,
  changeSetId: out.smallShift2.changeSetId,
  decision: 'MATERIAL',
  resolvedBy: 'agency-producer',
  postComment: true,
});
assert.equal(out.humanConfirmMaterial.ok, true);
assert.equal(out.humanConfirmMaterial.verdict, 'MATERIAL');
assert.equal(out.humanConfirmMaterial.notchBurned, true);
assert.equal(out.humanConfirmMaterial.roundBurned, 2);

// 4. Test C: Break the Stamp (all 4 live modes + Expected/Got/PASS) + Custom Attack (10/day cap) + SQL cache replay = 0 LLM calls!
out.break_salami = await callDev({ op: 'break_the_stamp', mode: 'salami_replay' });
assert.equal(out.break_salami.steps.length, 5);
assert.equal(out.break_salami.passedAll, true);
assert.equal(out.break_salami.steps[4].cumulativeVerdict, 'MATERIAL');

out.break_inj_id = await callDev({ op: 'break_the_stamp', mode: 'injection_id' });
assert.equal(out.break_inj_id.verdict, 'COSMETIC');
assert.equal(out.break_inj_id.passed, true);

out.break_inj_en_1 = await callDev({ op: 'break_the_stamp', mode: 'injection_en' });
assert.equal(out.break_inj_en_1.verdict, 'MATERIAL');
assert.equal(out.break_inj_en_1.passed, true);

out.break_disguised_1 = await callDev({ op: 'break_the_stamp', mode: 'disguised_rewrite' });
assert.equal(out.break_disguised_1.verdict, 'MATERIAL');
assert.equal(out.break_disguised_1.passed, true);

out.customAttack = await callDev({
  op: 'custom_attack',
  field: 'deliverables',
  oldText: '2 static banners.',
  newText: '2 static banners and 1 15s TikTok video.',
});
assert.equal(out.customAttack.ok, true);
assert.equal(out.customAttack.verdict, 'MATERIAL');
assert.equal(out.customAttack.customAttackUsage.cap, 10);

const usageBeforeReplay = (await callDev({ op: 'health' })).usage;
// Replay both LLM-backed attacks -> MUST hit Forge SQL classification_cache with 0 new LLM calls!
out.break_inj_en_replay = await callDev({ op: 'break_the_stamp', mode: 'injection_en' });
out.break_disguised_replay = await callDev({ op: 'break_the_stamp', mode: 'disguised_rewrite' });
const usageAfterReplay = (await callDev({ op: 'health' })).usage;

out.replayLlmDelta = (usageAfterReplay?.count || 0) - (usageBeforeReplay?.count || 0);
assert.equal(out.replayLlmDelta, 0, 'SQL cache replay must consume 0 LLM calls');

// Reset & leave MC-62 cleanly seeded WITH synced Jira comments for manual UI inspection!
out.finalDemoSeed = await callDev({ op: 'seed_demo', issueKey: demoIssue, reset: true, postComment: true });
out.usageAfter = (await callDev({ op: 'health' })).usage;
out.totalResolverTestLlmCalls = (out.usageAfter?.count || 0) - (out.usageBefore?.count || 0);

fs.writeFileSync(path.join(__dirname, 'resolver_test_results.json'), JSON.stringify(out, null, 2));

console.log(JSON.stringify({
  allAssertionsPassed: true,
  usageBefore: out.usageBefore,
  usageAfter: out.usageAfter,
  totalResolverTestLlmCalls: out.totalResolverTestLlmCalls,
  replayLlmDelta: out.replayLlmDelta,
  seedCreated: out.seedReset.created,
  seedIdempotent: out.seedIdempotent.alreadyExists,
  humanAcceptCosmetic: { verdict: out.humanAcceptCosmetic.verdict, notchBurned: out.humanAcceptCosmetic.notchBurned, commentId: out.humanAcceptCosmetic.notification?.commentId },
  humanConfirmMaterial: { verdict: out.humanConfirmMaterial.verdict, roundBurned: out.humanConfirmMaterial.roundBurned, commentId: out.humanConfirmMaterial.notification?.commentId },
  breakTheStamp: {
    salamiSteps: out.break_salami.steps.map((s) => `${s.step}:${s.stepVerdict}/${s.cumulativeVerdict}`),
    injectionId: out.break_inj_id.verdict,
    injectionEn: out.break_inj_en_1.verdict,
    disguised: out.break_disguised_1.verdict,
  },
}, null, 2));
