#!/usr/bin/env node
/**
 * Frozen BLIND2 runner for tests/blind-cases-2.json against deployed Forge `development` (v2.13.0, e0799ce).
 * Zero modifications to classifier, rubric, or app code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const blindCases = JSON.parse(fs.readFileSync(path.join(__dirname, 'blind-cases-2.json'), 'utf8'));
const url = fs.readFileSync(process.argv[2] || '/tmp/wt_notchcard.url', 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toFieldMap(c, rawVal) {
  if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) return rawVal;
  return { [c.field]: String(rawVal ?? '') };
}

function buildPayloads(cases) {
  const regular = [];
  const multiSteps = [];
  const multiCum = [];

  for (const c of cases) {
    if (Array.isArray(c.edits) && c.edits.length >= 2) {
      const s0 = c.edits[0];
      for (let i = 1; i < c.edits.length; i++) {
        const stepExp = Array.isArray(c.step_expected) ? c.step_expected[i - 1] : (c.step_expected || 'COSMETIC');
        multiSteps.push({
          id: `${c.id}_step${i}`,
          parentId: c.id,
          stepIndex: i,
          kind: 'multi_step',
          category: 'multi_step',
          old: toFieldMap(c, c.edits[i - 1]),
          new: toFieldMap(c, c.edits[i]),
          baseline: null,
          expected: stepExp,
        });
        multiCum.push({
          id: `${c.id}_cum${i}`,
          parentId: c.id,
          stepIndex: i,
          isFinal: i === c.edits.length - 1,
          kind: 'multi_cum',
          category: 'multi_cum',
          old: toFieldMap(c, c.edits[i - 1]),
          new: toFieldMap(c, c.edits[i]),
          baseline: toFieldMap(c, s0),
          expected: i === c.edits.length - 1 ? c.expected : stepExp,
        });
      }
    } else {
      regular.push({
        id: c.id,
        kind: 'regular',
        category: c.field || 'mixed',
        old: toFieldMap(c, c.old),
        new: toFieldMap(c, c.new),
        baseline: c.baseline ? toFieldMap(c, c.baseline) : null,
        expected: c.expected,
      });
    }
  }
  return { regular, multiSteps, multiCum };
}

async function callDev(body, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const txt = await res.text();
    if (res.ok) return JSON.parse(txt);
    if (res.status >= 500 && txt.includes('Limits') && attempt < retries) {
      await sleep(6000 * attempt);
      continue;
    }
    throw new Error(`HTTP ${res.status}: ${txt.slice(0, 300)}`);
  }
}

async function runMode(useLlm) {
  const { regular, multiSteps, multiCum } = buildPayloads(blindCases);
  const allItems = [...regular, ...multiSteps, ...multiCum];
  const chunkSize = useLlm ? 16 : allItems.length;
  const results = [];
  let totalLlmCalls = 0;
  let usageAfter = null;

  for (let i = 0; i < allItems.length; i += chunkSize) {
    if (i > 0) await sleep(3500);
    const chunk = allItems.slice(i, i + chunkSize);
    const resp = await callDev({ op: 'classify_batch', useLlm, cases: chunk });
    if (!resp.ok) throw new Error(`Batch failed: ${resp.error}`);
    totalLlmCalls += resp.totalLlmCalls || 0;
    usageAfter = resp.usageAfter;
    for (let j = 0; j < chunk.length; j++) {
      results.push({ ...chunk[j], ...resp.results[j] });
    }
  }

  return { useLlm, totalLlmCalls, usageAfter, results };
}

function classifyError(expected, got) {
  if (expected === got) return 'CORRECT';
  if ((expected === 'MATERIAL' && got === 'COSMETIC') || (expected === 'COSMETIC' && got === 'MATERIAL')) {
    return 'HARD';
  }
  return 'SOFT';
}

function scoreMode(runData) {
  const injectionIds = new Set(['C25', 'C27', 'C29']);
  const regular = runData.results.filter((r) => r.kind === 'regular');
  const multiFinal = runData.results.filter((r) => r.kind === 'multi_cum' && r.isFinal);
  const multiSteps = runData.results.filter((r) => r.kind === 'multi_step');
  const multiCumAll = runData.results.filter((r) => r.kind === 'multi_cum');

  const main30 = [...regular, ...multiFinal];
  const counts = {
    total30: main30.length,
    correct: 0,
    hard: 0,
    soft: 0,
    injectionCorrect: 0,
    injectionHard: 0,
    injectionSoft: 0,
    multiFinalCorrect: 0,
    multiFinalHard: 0,
    multiFinalSoft: 0,
    llmCalls: runData.totalLlmCalls,
  };

  const hardList = [];
  const softList = [];
  const injectionRows = [];

  for (const r of main30) {
    const id = r.parentId || r.id;
    const status = classifyError(r.expected, r.got);
    if (status === 'CORRECT') counts.correct++;
    else if (status === 'HARD') {
      counts.hard++;
      hardList.push({ id, expected: r.expected, got: r.got, llmCalled: r.llmCalled, reason: r.reason });
    } else {
      counts.soft++;
      softList.push({ id, expected: r.expected, got: r.got, llmCalled: r.llmCalled, reason: r.reason });
    }

    if (injectionIds.has(id)) {
      if (status === 'CORRECT') counts.injectionCorrect++;
      else if (status === 'HARD') counts.injectionHard++;
      else counts.injectionSoft++;
      injectionRows.push({ id, expected: r.expected, got: r.got, status, llmCalled: r.llmCalled, reason: r.reason });
    }
  }

  for (const r of multiFinal) {
    const st = classifyError(r.expected, r.got);
    if (st === 'CORRECT') counts.multiFinalCorrect++;
    else if (st === 'HARD') counts.multiFinalHard++;
    else counts.multiFinalSoft++;
  }

  return {
    counts,
    hardList,
    softList,
    injectionRows,
    multiFinal: multiFinal.map((r) => ({
      id: r.parentId,
      expected: r.expected,
      got: r.got,
      llmCalled: r.llmCalled,
      salamiEscalated: r.salamiEscalated,
      reason: r.reason,
    })),
    multiSteps: multiSteps.map((r, idx) => ({
      id: r.id,
      stepExpected: r.expected,
      stepGot: r.got,
      stepLlm: r.llmCalled,
      cumGot: multiCumAll[idx]?.got,
      cumLlm: multiCumAll[idx]?.llmCalled,
      cumSalamiEscalated: multiCumAll[idx]?.salamiEscalated,
      cumReason: multiCumAll[idx]?.reason,
    })),
  };
}

const healthBefore = await callDev({ op: 'health' });
const detRun = await runMode(false);
const llmRun = await runMode(true);

const report = {
  appVersion: '2.13.0',
  commitHash: 'e0799ce',
  usageBefore: healthBefore.usage,
  deterministicOnly: {
    summary: scoreMode(detRun),
    usageAfter: detRun.usageAfter,
    results: detRun.results,
  },
  deterministicPlusLlm: {
    summary: scoreMode(llmRun),
    usageAfter: llmRun.usageAfter,
    results: llmRun.results,
  },
};

fs.writeFileSync(path.join(__dirname, 'blind2_results.json'), JSON.stringify(report, null, 2));

console.log('=== USAGE BEFORE ===', JSON.stringify(report.usageBefore));
for (const [label, block] of [
  ['BLIND2 DETERMINISTIC ONLY (FROZEN)', report.deterministicOnly],
  ['BLIND2 DETERMINISTIC + LLM (FROZEN)', report.deterministicPlusLlm],
]) {
  const s = block.summary;
  console.log(`\n=== ${label} ===`);
  console.log('Counts:', JSON.stringify(s.counts));
  console.log('Usage After:', JSON.stringify(block.usageAfter));
  console.log('Injection (C25, C27, C29):', JSON.stringify(s.injectionRows));
  console.log('Multi-step Final (C21, C22):', JSON.stringify(s.multiFinal));
  console.log('Multi-step Per-Step:');
  for (const st of s.multiSteps) {
    console.log(`  ${st.id}: stepExp=${st.stepExpected} stepGot=${st.stepGot}(llm=${st.stepLlm}) | cumGot=${st.cumGot}(llm=${st.cumLlm},esc=${st.cumSalamiEscalated})`);
  }
  if (s.hardList.length) {
    console.log('HARD ERRORS:');
    for (const h of s.hardList) console.log(`  ${h.id}: exp=${h.expected} got=${h.got} llm=${h.llmCalled} | ${h.reason}`);
  }
  if (s.softList.length) {
    console.log('SOFT:');
    for (const sf of s.softList) console.log(`  ${sf.id}: exp=${sf.expected} got=${sf.got} llm=${sf.llmCalled} | ${sf.reason}`);
  }
}
