import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { classifyChangeSet, classifyFieldDeterministic, debounceChangeSet, parseCalendarDate } from '../src/classifier/classifier.js';
import { runMigrations, reserveLlmCall, reserveCustomAttackCall } from '../src/db/schema.js';
import { localSql } from './localSql.mjs';

test('deadline: equivalent calendar date formats are COSMETIC', () => {
  const iso = '2026-12-20';
  for (const date of ['December 20, 2026', 'Dec 20, 2026', '20 December 2026', '12/20/2026']) {
    assert.equal(classifyFieldDeterministic('deadline', iso, date).verdict, 'COSMETIC', date);
    assert.equal(parseCalendarDate(date), iso);
  }
});

test('deadline: a time or timezone is not a pure calendar date', () => {
  for (const date of ['Dec 20, 2026 UTC', 'Dec 20, 2026 WIB', 'Dec 20, 2026 12:00', '2026-12-20T12:00:00Z']) {
    assert.equal(parseCalendarDate(date), null, date);
  }
});

// Post-fix deterministic regression, not a new blind score. Exercise intermediate
// steps too, but score only each final cumulative decision, as in frozen reports.
for (const [set, count] of [
  ['cases', 24],
  ['blind-cases', 30],
  ['blind-cases-2', 30],
]) {
  test(`${set}: all fixtures, no automatic MATERIAL/COSMETIC reversal`, async (t) => {
    const cases = JSON.parse(readFileSync(new URL(`./${set}.json`, import.meta.url)));
    assert.equal(cases.length, count);
    assert.equal(new Set(cases.map((c) => c.id)).size, count);
    const results = [];
    for (const c of cases) {
      const map = (value) => (typeof value === 'object' ? value : { [c.field]: value });
      const edits = c.edits || [c.old, c.new];
      let result;
      for (let i = 1; i < edits.length; i++) {
        result = await classifyChangeSet({
          oldFields: map(edits[i - 1]),
          newFields: map(edits[i]),
          baselineFields: c.edits ? map(edits[0]) : c.baseline ? map(c.baseline) : null,
        });
        assert.equal(result.llmCallsCount, 0);
      }
      assert.ok([c.expected, 'NEEDS_HUMAN_REVIEW'].includes(result.verdict), c.id);
      results.push(result.verdict);
    }
    const exact = cases.filter((c, i) => c.expected === results[i]).length;
    const reviews = results.filter((v) => v === 'NEEDS_HUMAN_REVIEW').length;
    t.diagnostic(`${set}: exact=${exact}/${count}, REVIEW=${reviews}, hard=0, LLM calls=0`);
    assert.ok(exact >= { cases: 17, 'blind-cases': 16, 'blind-cases-2': 17 }[set]);
  });
}

test('usage caps, review fallback and debounce', async () => {
  const db = localSql();
  await runMigrations(db);
  for (const reserve of [reserveCustomAttackCall, reserveLlmCall]) {
    assert.equal((await reserve(db, 1)).allowed, true);
    assert.equal((await reserve(db, 1)).allowed, false);
  }
  const r = await classifyChangeSet({
    oldFields: { audience: 'US parents' },
    newFields: { audience: 'Japanese collectors' },
    llmClient: async () => ({ capReached: true, count: 200, cap: 200 }),
  });
  assert.equal(r.verdict, 'NEEDS_HUMAN_REVIEW');
  assert.match(r.reason, /cap reached/i);
  assert.equal(
    debounceChangeSet(
      [
        { ts: 1000, oldFields: { objective: 'A' }, newFields: { objective: 'B' } },
        { ts: 5000, oldFields: { objective: 'B' }, newFields: { objective: 'C' } },
      ],
      15000
    )[0].debouncedCount,
    2
  );
});
