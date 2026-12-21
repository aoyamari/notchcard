import { isClassification } from '../classifier/classifier.js';

/**
 * Persistent Forge SQL cache for classifier verdicts keyed by SHA-256 diff_hash
 * (rubricVersion | field | oldText | newText). Prevents redundant LLM calls on demo replays.
 */
export function createSqlDiffCache(sqlClient) {
  const mem = new Map();

  return {
    async has(hash) {
      if (mem.has(hash)) return true;
      const res = await sqlClient
        .prepare(`SELECT diff_hash, field_name, verdict, reason, confidence FROM classification_cache WHERE diff_hash = ?`)
        .bindParams(hash)
        .execute();
      const row = res?.rows?.[0];
      if (!row || row.diff_hash !== hash) return false;
      // SQL DECIMAL may be serialized as text; model outputs must never be coerced.
      const confidence = typeof row.confidence === 'string' && /^\d+(?:\.\d+)?$/.test(row.confidence)
        ? Number(row.confidence) : row.confidence;
      const result = { field: row.field_name, verdict: row.verdict, reason: row.reason, confidence };
      if (!isClassification(result, row.field_name)) return false;
      mem.set(hash, { ...result, decided: true, diffHash: hash });
      return true;
    },

    async get(hash) {
      if (mem.has(hash)) return mem.get(hash);
      const found = await this.has(hash);
      return found ? mem.get(hash) : undefined;
    },

    async set(hash, value) {
      const { field, verdict, reason, confidence } = value ?? {};
      if (!isClassification({ field, verdict, reason, confidence }, field)) return;
      await sqlClient
        .prepare(
          `INSERT INTO classification_cache (diff_hash, field_name, verdict, reason, confidence, version)
           VALUES (?, ?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE verdict = VALUES(verdict), reason = VALUES(reason), confidence = VALUES(confidence), version = version + 1`
        )
        .bindParams(hash, field, verdict, reason, confidence)
        .execute();
      mem.set(hash, value);
    },
  };
}
