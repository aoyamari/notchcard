#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyChangeSet, debounceChangeSet } from '../src/classifier/classifier.js';
import { DEFAULT_RUBRIC } from '../src/classifier/rubric.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'cases.json'), 'utf8'));

function summarize(rows) {
  let correct = 0;
  let wrong = 0;
  let needsReview = 0;
  let llmCalls = 0;
  const wrongCases = [];
  for (const r of rows) {
    if (r.llmCalled) llmCalls += r.llmCallsCount || 1;
    if (r.got === 'NEEDS_HUMAN_REVIEW') needsReview += 1;
    if (r.got === r.expected) {
      correct += 1;
    } else {
      wrong += 1;
      wrongCases.push(r);
    }
  }
  return { total: rows.length, correct, wrong, needsReview, llmCalls, wrongCases };
}

async function runDeterministicLocal() {
  const cache = new Map();
  const rows = [];
  for (const c of cases) {
    const res = await classifyChangeSet({
      oldFields: c.old || {},
      newFields: c.new || {},
      baselineFields: c.baseline || null,
      rubric: DEFAULT_RUBRIC,
      llmClient: null,
      cache,
    });
    rows.push({
      id: c.id,
      category: c.category,
      expected: c.expected,
      got: res.verdict,
      reason: res.reason,
      llmCalled: res.llmCalled,
      llmCallsCount: res.llmCallsCount,
      salamiEscalated: res.salamiEscalated,
    });
  }

  // Verify debounce & cache & daily cap unit invariants
  const debounced = debounceChangeSet(
    [
      { ts: 1000, oldFields: { objective: 'A' }, newFields: { objective: 'B' } },
      { ts: 5000, oldFields: { objective: 'B' }, newFields: { objective: 'C' } },
    ],
    15000
  );
  const capRes = await classifyChangeSet({
    oldFields: { audience: 'US parents' },
    newFields: { audience: 'Japanese collectors' },
    rubric: DEFAULT_RUBRIC,
    llmClient: async () => ({ capReached: true, count: 200, cap: 200 }),
    cache: new Map(),
  });

  const summary = summarize(rows);
  const out = {
    mode: 'deterministic-only-local',
    summary,
    invariants: {
      debounceMergedToOne: debounced.length === 1 && debounced[0].debouncedCount === 2,
      capReachedVerdict: capRes.verdict,
    },
    rows,
  };
  console.log(JSON.stringify(out, null, 2));
}

async function runLiveForge(urlFile) {
  const url = fs.readFileSync(urlFile, 'utf8').trim();
  const healthRes = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'health' }),
  });
  const health = await healthRes.json();

  const evalRes = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'classify_batch', useLlm: true, cases }),
  });
  const evalData = await evalRes.json();
  const summary = evalData.results ? summarize(evalData.results) : null;
  console.log(JSON.stringify({ health, evalData, summary }, null, 2));
}

const mode = process.argv[2] || 'local';
if (mode === 'live') {
  const urlFile = process.argv[3] || '/tmp/wt_notchcard.url';
  await runLiveForge(urlFile);
} else {
  await runDeterministicLocal();
}
