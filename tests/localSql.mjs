// Execute production queries on an isolated relational database. Only DDL dialect
// and INSERT IGNORE differ; this is not a TiDB or Forge permission emulator.
import { DatabaseSync } from 'node:sqlite';
export function localSql() {
  const db = new DatabaseSync(':memory:');
  const sql = {
    db,
    async executeDDL(query) {
      sql.before?.(query);
      const col = query.match(/ALTER TABLE (\w+) ADD COLUMN IF NOT EXISTS (\w+)/i);
      if (
        col &&
        db
          .prepare(`PRAGMA table_info(${col[1]})`)
          .all()
          .some((c) => c.name === col[2])
      )
        return;
      db.exec(
        query
          .replace('ADD COLUMN IF NOT EXISTS', 'ADD COLUMN')
          .replaceAll(' ON UPDATE CURRENT_TIMESTAMP', '')
          .replace(/,\s*INDEX \w+\s*\([^)]*\)/gi, '')
      );
    },
    prepare(query) {
      let args = [];
      return {
        bindParams(...values) {
          args = values;
          return this;
        },
        async execute() {
          sql.before?.(query, args);
          const st = db.prepare(
            query
              .replace(/INSERT IGNORE/i, 'INSERT OR IGNORE')
              .replace(
                /ON DUPLICATE KEY UPDATE[\s\S]*/i,
                'ON CONFLICT(diff_hash) DO UPDATE SET verdict=excluded.verdict, reason=excluded.reason, confidence=excluded.confidence, version=version+1'
              )
          );
          if (/^\s*SELECT/i.test(query)) return { rows: st.all(...args) };
          return { rows: { affectedRows: st.run(...args).changes } };
        },
      };
    },
  };
  return sql;
}
