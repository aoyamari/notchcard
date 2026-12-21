/**
 * Notchcard Forge SQL (MySQL) flat schema & migrations.
 * All mutable tables include an optimistic concurrency `version` column.
 */

export const DAILY_LLM_CAP = 200;
export const CUSTOM_ATTACK_DAILY_CAP = 10;

export const MIGRATIONS = [
  {
    name: 'v001_briefs',
    sql: `CREATE TABLE IF NOT EXISTS briefs (
      id VARCHAR(64) PRIMARY KEY,
      issue_key VARCHAR(32) NOT NULL UNIQUE,
      campaign_name VARCHAR(255) NOT NULL,
      agency_name VARCHAR(255) NOT NULL,
      included_rounds INT NOT NULL DEFAULT 3,
      burned_rounds INT NOT NULL DEFAULT 0,
      current_brief_version INT NOT NULL DEFAULT 1,
      baseline_brief_version INT NOT NULL DEFAULT 1,
      rubric_snapshot_id VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
      version INT NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`,
  },
  {
    name: 'v002_brief_versions',
    sql: `CREATE TABLE IF NOT EXISTS brief_versions (
      id VARCHAR(64) PRIMARY KEY,
      brief_id VARCHAR(64) NOT NULL,
      brief_version INT NOT NULL,
      objective TEXT,
      audience TEXT,
      deliverables TEXT,
      format_specs TEXT,
      mandatory_copy TEXT,
      deadline VARCHAR(64),
      authored_by VARCHAR(128),
      version INT NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_bv_brief (brief_id, brief_version)
    )`,
  },
  {
    name: 'v003_change_sets',
    sql: `CREATE TABLE IF NOT EXISTS change_sets (
      id VARCHAR(64) PRIMARY KEY,
      brief_id VARCHAR(64) NOT NULL,
      from_version INT NOT NULL,
      to_version INT NOT NULL,
      changed_fields VARCHAR(255) NOT NULL,
      diff_hash VARCHAR(64) NOT NULL,
      debounced_count INT NOT NULL DEFAULT 1,
      authored_by VARCHAR(128),
      version INT NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_cs_brief (brief_id),
      INDEX idx_cs_hash (diff_hash)
    )`,
  },
  {
    name: 'v004_classifications',
    sql: `CREATE TABLE IF NOT EXISTS classifications (
      id VARCHAR(64) PRIMARY KEY,
      change_set_id VARCHAR(64) NOT NULL,
      diff_hash VARCHAR(64) NOT NULL,
      field_name VARCHAR(64) NOT NULL,
      verdict VARCHAR(32) NOT NULL,
      reason TEXT NOT NULL,
      confidence DECIMAL(4,3) NOT NULL DEFAULT 1.000,
      llm_called TINYINT(1) NOT NULL DEFAULT 0,
      model_id VARCHAR(64),
      salami_escalated TINYINT(1) NOT NULL DEFAULT 0,
      version INT NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_cls_cs (change_set_id),
      INDEX idx_cls_hash (diff_hash)
    )`,
  },
  {
    name: 'v005_notches',
    sql: `CREATE TABLE IF NOT EXISTS notches (
      id VARCHAR(64) PRIMARY KEY,
      brief_id VARCHAR(64) NOT NULL,
      round_number INT NOT NULL,
      change_set_id VARCHAR(64) NOT NULL,
      baseline_version INT NOT NULL,
      new_version INT NOT NULL,
      reason TEXT NOT NULL,
      notified_comment_id VARCHAR(64),
      version INT NOT NULL DEFAULT 1,
      burned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_notch_brief (brief_id, round_number)
    )`,
  },
  {
    name: 'v006_rubric_snapshots',
    sql: `CREATE TABLE IF NOT EXISTS rubric_snapshots (
      id VARCHAR(64) PRIMARY KEY,
      rubric_version VARCHAR(32) NOT NULL,
      rubric_json TEXT NOT NULL,
      locked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      version INT NOT NULL DEFAULT 1
    )`,
  },
  {
    name: 'v007_llm_usage',
    sql: `CREATE TABLE IF NOT EXISTS llm_usage (
      usage_date VARCHAR(10) PRIMARY KEY,
      call_count INT NOT NULL DEFAULT 0,
      daily_cap INT NOT NULL DEFAULT 200,
      version INT NOT NULL DEFAULT 1,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`,
  },
  {
    name: 'v008_classification_cache',
    sql: `CREATE TABLE IF NOT EXISTS classification_cache (
      diff_hash VARCHAR(64) PRIMARY KEY,
      field_name VARCHAR(64) NOT NULL,
      verdict VARCHAR(32) NOT NULL,
      reason TEXT NOT NULL,
      confidence DECIMAL(4,3) NOT NULL DEFAULT 1.000,
      version INT NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
  },
  {
    name: 'v009_custom_attack_usage',
    sql: `CREATE TABLE IF NOT EXISTS custom_attack_usage (
      usage_date VARCHAR(10) PRIMARY KEY,
      call_count INT NOT NULL DEFAULT 0,
      daily_cap INT NOT NULL DEFAULT 10,
      version INT NOT NULL DEFAULT 1,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`,
  },
  // Legacy records are never inferred to be demos. Do not deduplicate existing
  // rows silently: a failed unique index blocks use until operator reconciliation.
  { name: 'v010_demo', sql: `ALTER TABLE briefs ADD COLUMN IF NOT EXISTS is_demo TINYINT NOT NULL DEFAULT 0` },
  { name: 'v011_journal', sql: `ALTER TABLE briefs ADD COLUMN IF NOT EXISTS pending_op MEDIUMTEXT` },
  {
    name: 'v012_versions',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS uq_brief_version ON brief_versions (brief_id, brief_version)`,
  },
  {
    name: 'v013_rounds',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS uq_brief_round ON notches (brief_id, round_number)`,
  },
  { name: 'v014_burn', sql: `CREATE UNIQUE INDEX IF NOT EXISTS uq_burn ON notches (change_set_id)` },
  {
    name: 'v015_decisions',
    sql: `CREATE TABLE IF NOT EXISTS review_decisions (
    change_set_id VARCHAR(64) PRIMARY KEY, brief_id VARCHAR(64) NOT NULL,
    decision VARCHAR(32) NOT NULL, resolved_by VARCHAR(128) NOT NULL,
    resolved_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_review (brief_id)
  )`,
  },
  {
    name: 'v016_outbox',
    sql: `CREATE TABLE IF NOT EXISTS brief_notifications (
    id VARCHAR(64) PRIMARY KEY, brief_id VARCHAR(64) NOT NULL,
    delivery VARCHAR(16) NOT NULL, comment_id VARCHAR(64), INDEX idx_delivery (brief_id)
  )`,
  },
  { name: 'v017_marker', sql: `CREATE TABLE IF NOT EXISTS notchcard_schema_v17 (id INT PRIMARY KEY)` },
];

// A durable per-install completion marker, never a process-wide tenant flag.
// The marker is created last; every preceding statement is safe to re-run.
export async function runMigrations(sqlClient) {
  try {
    await sqlClient.prepare('SELECT id FROM notchcard_schema_v17 LIMIT 1').execute();
    return [];
  } catch {
    const completed = [];
    for (const migration of MIGRATIONS) {
      await sqlClient.executeDDL(migration.sql);
      completed.push(migration.name);
    }
    return completed;
  }
}

export function utcDateKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * Atomically checks and increments the per-install daily LLM usage counter (cap = 200/day).
 * Returns { allowed: boolean, count: number, cap: number, date: string }.
 */
export async function reserveLlmCall(sqlClient, cap = DAILY_LLM_CAP) {
  const today = utcDateKey();
  await sqlClient
    .prepare(`INSERT IGNORE INTO llm_usage (usage_date, call_count, daily_cap, version) VALUES (?, 0, ?, 1)`)
    .bindParams(today, cap)
    .execute();

  const upd = await sqlClient
    .prepare(
      `UPDATE llm_usage SET call_count = call_count + 1, version = version + 1 WHERE usage_date = ? AND call_count < daily_cap`
    )
    .bindParams(today)
    .execute();

  const rowRes = await sqlClient
    .prepare(`SELECT call_count, daily_cap, version FROM llm_usage WHERE usage_date = ?`)
    .bindParams(today)
    .execute();

  const row = rowRes?.rows?.[0] || { call_count: cap, daily_cap: cap };
  const affected = upd?.rows?.affectedRows ?? upd?.affectedRows ?? 0;
  return {
    allowed: affected > 0,
    count: Number(row.call_count),
    cap: Number(row.daily_cap),
    date: today,
  };
}

export async function getLlmUsageToday(sqlClient) {
  const today = utcDateKey();
  const rowRes = await sqlClient
    .prepare(`SELECT call_count, daily_cap, version FROM llm_usage WHERE usage_date = ?`)
    .bindParams(today)
    .execute();
  const row = rowRes?.rows?.[0];
  return {
    date: today,
    count: row ? Number(row.call_count) : 0,
    cap: row ? Number(row.daily_cap) : DAILY_LLM_CAP,
  };
}

export async function reserveCustomAttackCall(sqlClient, cap = CUSTOM_ATTACK_DAILY_CAP) {
  const today = utcDateKey();
  await sqlClient
    .prepare(
      `INSERT IGNORE INTO custom_attack_usage (usage_date, call_count, daily_cap, version) VALUES (?, 0, ?, 1)`
    )
    .bindParams(today, cap)
    .execute();

  const upd = await sqlClient
    .prepare(
      `UPDATE custom_attack_usage SET call_count = call_count + 1, version = version + 1 WHERE usage_date = ? AND call_count < daily_cap`
    )
    .bindParams(today)
    .execute();

  const rowRes = await sqlClient
    .prepare(`SELECT call_count, daily_cap FROM custom_attack_usage WHERE usage_date = ?`)
    .bindParams(today)
    .execute();
  const row = rowRes?.rows?.[0] || { call_count: cap, daily_cap: cap };
  const affected = upd?.rows?.affectedRows ?? upd?.affectedRows ?? 0;
  return {
    allowed: affected > 0,
    count: Number(row.call_count),
    cap: Number(row.daily_cap),
    remaining: Math.max(0, Number(row.daily_cap) - Number(row.call_count)),
    date: today,
  };
}

export async function getCustomAttackUsageToday(sqlClient) {
  const today = utcDateKey();
  const rowRes = await sqlClient
    .prepare(`SELECT call_count, daily_cap FROM custom_attack_usage WHERE usage_date = ?`)
    .bindParams(today)
    .execute();
  const row = rowRes?.rows?.[0];
  const count = row ? Number(row.call_count) : 0;
  const cap = row ? Number(row.daily_cap) : CUSTOM_ATTACK_DAILY_CAP;
  return { date: today, count, cap, remaining: Math.max(0, cap - count) };
}
