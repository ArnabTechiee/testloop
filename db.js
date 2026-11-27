import pg from "pg";
const { Pool } = pg;

// Render's External Database URL needs SSL. Set DB_SSL=false only for a local Postgres.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === "false" ? false : { rejectUnauthorized: false },
});

export async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS workspaces (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      api_key     TEXT UNIQUE NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS tests (
      id                  TEXT PRIMARY KEY,
      workspace_id        TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      title               TEXT NOT NULL,
      subject             TEXT,
      instructions        TEXT,
      time_limit_minutes  INT,
      questions           JSONB NOT NULL DEFAULT '[]',
      status              TEXT NOT NULL DEFAULT 'draft',
      parent_test_id      TEXT,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id                SERIAL PRIMARY KEY,
      test_id           TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
      student_name      TEXT NOT NULL,
      answers           JSONB NOT NULL,
      score             INT NOT NULL,
      total             INT NOT NULL,
      duration_seconds  INT,
      created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_tests_workspace ON tests(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_attempts_test ON attempts(test_id);
  `);

  // Demo workspace for reviewers. Its access key comes from DEMO_KEY.
  const demoKey = process.env.DEMO_KEY || "demo-tutor-key";
  await pool.query(
    `INSERT INTO workspaces (id, name, api_key) VALUES ('demo', 'Demo Tutor', $1)
     ON CONFLICT (id) DO UPDATE SET api_key = EXCLUDED.api_key`,
    [demoKey]
  );

  console.log("Database ready");
}
