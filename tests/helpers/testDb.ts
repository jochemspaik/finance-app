import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../server/db/schema.ts';
import { DDL } from '../../server/db/index.ts';

export function createTestDb() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(DDL);

  return drizzle({ client: sqlite, schema });
}

export type TestDb = ReturnType<typeof createTestDb>;
