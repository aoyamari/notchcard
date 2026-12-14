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
      if (!row) return false;
      mem.set(hash, {
        decided: true,
        verdict: row.verdict,
        field: row.field_name,
        reason: row.reason,
        confidence: Number(row.confidence ?? 1.0),
        diffHash: row.diff_hash,
      });
      return true;
    },

    async get(hash) {
      if (mem.has(hash)) return mem.get(hash);
      const found = await this.has(hash);
      return found ? mem.get(hash) : undefined;
    },

    async set(hash, value) {
      mem.set(hash, value);
      await sqlClient
        .prepare(
          `INSERT INTO classification_cache (diff_hash, field_name, verdict, reason, confidence, version)
           VALUES (?, ?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE verdict = VALUES(verdict), reason = VALUES(reason), confidence = VALUES(confidence), version = version + 1`
        )
        .bindParams(
          hash,
          String(value.field || 'unknown'),
          String(value.verdict || 'NEEDS_HUMAN_REVIEW'),
          String(value.reason || ''),
          Number(value.confidence ?? 1.0)
        )
        .execute();
    },
  };
}
