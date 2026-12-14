import { createRequire } from "node:module";
// createRequire: Vite (vitest) can't resolve the node:sqlite builtin through `import`
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

export function openDb(file = process.env.DB_FILE ?? "timeslot.db") {
  const db = new DatabaseSync(file);
  const columns = (table: string) =>
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

  // Schema v1 (everyone marks free time) had events.dates; it is incompatible, and was dev data only.
  if (columns("events").includes("dates")) {
    db.exec(`DROP TABLE IF EXISTS availability; DROP TABLE IF EXISTS participants; DROP TABLE IF EXISTS events;`);
  }
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS events(
      id TEXT PRIMARY KEY, title TEXT NOT NULL, location TEXT, organizer_name TEXT NOT NULL,
      organizer_token TEXT NOT NULL, finalized_slot_id INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS guests(
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL UNIQUE REFERENCES events(id) ON DELETE CASCADE,
      name TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS slots(
      id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,
      author TEXT NOT NULL CHECK(author IN ('admin','guest')),
      accepted INTEGER NOT NULL DEFAULT 0, declined INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  `);
  // Additive migrations are detected from the actual columns, not a version number.
  if (!columns("slots").includes("declined")) {
    db.exec("ALTER TABLE slots ADD COLUMN declined INTEGER NOT NULL DEFAULT 0");
  }
  return db;
}
export type Db = ReturnType<typeof openDb>;
