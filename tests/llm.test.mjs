import test from 'node:test';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import { classifyChangeSet, computeDiffHash, CLASSIFICATION_TOOL_SCHEMA } from '../src/classifier/classifier.js';
import { createSqlDiffCache } from '../src/db/sqlCache.js';

const change = { oldFields: { objective: 'Raise awareness' }, newFields: { objective: 'Drive purchases' } };
const valid = { verdict: 'MATERIAL', field: 'objective', reason: 'Goal changed.', confidence: 1 };

test('invalid model results go to human review without poisoning retries', async () => {
  for (const result of [
    { ...valid, verdict: 'material' }, { ...valid, verdict: 'OTHER' },
    ...['1', null, true, NaN, Infinity, -0.1, 1.1].map(confidence => ({ ...valid, confidence })),
    { ...valid, field: 'deadline' }, { ...valid, reason: '   ' }, { ...valid, reason: 1 },
    { ...valid, extra: true }, { verdict: 'MATERIAL', confidence: 1, reason: 'Missing field' },
    null, [valid],
  ]) {
    const cache = new Map();
    const out = await classifyChangeSet({ ...change, cache, llmClient: async () => ({ result }) });
    assert.equal(out.verdict, 'NEEDS_HUMAN_REVIEW');
    assert.equal(out.confidence, 0);
    assert.equal(out.field, 'objective');
    assert.equal(cache.size, 0);
    const retry = await classifyChangeSet({ ...change, cache, llmClient: async () => ({ result: valid }) });
    assert.equal(retry.verdict, 'MATERIAL');
    assert.equal(cache.size, 1);
  }
});

test('legacy hashes cannot bypass custom confidence thresholds; valid reviews cache', async () => {
  const args = ['custom', 'objective', 'Raise awareness', 'Drive purchases'];
  const cache = new Map([[computeDiffHash(...args, '2.8.0'), valid]]);
  for (const confidence of [0.8, 0]) {
    const options = { ...change, cache, rubric: { rubricVersion: 'custom', minConfidence: 0.9 },
      llmClient: async () => ({ result: { ...valid, confidence } }) };
    const out = await classifyChangeSet(options);
    assert.equal(out.verdict, 'NEEDS_HUMAN_REVIEW');
    assert.equal(out.confidence, confidence);
    assert.equal((await classifyChangeSet(options)).llmCallsCount, 0);
    cache.delete(computeDiffHash(...args));
  }
});

test('provider failures never echo error details into the classification', async () => {
  for (const llmClient of [async () => ({ error: 'private detail' }), async () => { throw Error('private detail'); }, async () => { throw null; }]) {
    const out = await classifyChangeSet({ ...change, llmClient });
    assert.equal(out.verdict, 'NEEDS_HUMAN_REVIEW');
    assert.doesNotMatch(JSON.stringify(out), /private detail/);
  }
});

// Replace only platform services; exercise the actual adapter without Forge access.
async function adapterFixture() {
  const modules = {
    '@forge/llm': 'export const list = () => []; export const chat = () => state.reply(); export const state = {};',
    '@forge/sql': 'export default {};',
    '../db/schema.js': 'export const DAILY_LLM_CAP = 200, runMigrations = async () => {}, reserveLlmCall = async () => ({ allowed: true });',
  };
  const hooks = registerHooks({ resolve(name, context, next) {
    return Object.hasOwn(modules, name)
      ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(modules[name])}` }
      : next(name, context);
  } });
  try {
    const { createForgeLlmClient } = await import('../src/llm/forgeLlmAdapter.js');
    const { state } = await import('@forge/llm');
    const client = createForgeLlmClient();
    return reply => {
      state.reply = reply;
      return client({ field: 'objective', tool: CLASSIFICATION_TOOL_SCHEMA });
    };
  } finally { hooks.deregister(); }
}

test('only a single submit_classification tool call with valid arguments is accepted', async () => {
  const invoke = await adapterFixture();
  const call = (args, name = 'submit_classification') => ({ type: 'function', function: { name, arguments: args } });
  const good = call(JSON.stringify(valid));
  const choice = calls => ({ finish_reason: 'tool_calls', message: { tool_calls: calls } });
  for (const choices of [
    [{ message: { content: JSON.stringify(valid) } }], [choice([call(valid, 'other')])],
    [choice([good, good])], [choice([good]), choice([good])], [choice([call({ ...valid, field: 'deadline' })])],
    [choice([call('private detail')])], [{ ...choice([good]), finish_reason: 'length' }],
  ]) {
    const response = await invoke(() => ({ choices }));
    assert.ok(response.error);
    assert.doesNotMatch(response.error, /private detail/);
    assert.equal(response.result, undefined);
  }
  for (const tool of [good, call(valid)]) {
    assert.deepEqual((await invoke(() => ({ choices: [choice([tool])] }))).result, valid);
  }
});

test('adapter hides thrown provider details', async () => {
  const invoke = await adapterFixture();
  const response = await invoke(() => { throw Error('private detail'); });
  assert.doesNotMatch(response.error, /private detail/);
});

test('SQL cache rejects invalid writes and corrupt rows but supports SQL decimals', async () => {
  const row = { diff_hash: 'key', field_name: 'objective', verdict: 'MATERIAL', reason: 'Changed', confidence: null };
  let writes = 0;
  const cache = createSqlDiffCache({ prepare(query) {
    if (query.includes('INSERT')) writes++;
    return { bindParams: () => ({ execute: async () => ({ rows: [row] }) }) };
  } });
  await cache.set('key', { ...valid, confidence: '1' });
  assert.equal(writes, 0);
  for (const confidence of [null, '', ' ', '1.5', false, '0x1']) {
    row.confidence = confidence;
    assert.equal(await cache.has('key'), false);
  }
  row.confidence = '0.900';
  assert.equal((await cache.get('key')).confidence, 0.9);
  await cache.set('key', valid);
  assert.equal(writes, 1);
});

test('cached classifications cannot substitute another field or malformed verdict', async () => {
  for (const hit of [{ ...valid, field: 'deadline' }, { ...valid, verdict: 'material' }]) {
    const cache = { has: () => true, get: () => hit, set: () => {} };
    const out = await classifyChangeSet({ ...change, cache, llmClient: async () => ({ result: valid }) });
    assert.equal(out.field, 'objective');
    assert.equal(out.verdict, 'MATERIAL');
    assert.equal(out.llmCallsCount, 1);
  }
});

test('the requested schema locks the field and requires a nonblank reason', async () => {
  let schema;
  await classifyChangeSet({ ...change, llmClient: async ({ tool }) => {
    schema = tool.function.parameters;
    return { result: valid };
  } });
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.properties.field.enum, ['objective']);
  assert.equal(schema.properties.reason.minLength, 1);
  assert.deepEqual(schema.required.toSorted(), Object.keys(valid).sort());
});
