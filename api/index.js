// api/index.js
import express from "express";
import cors from "cors";
import { Pool } from "pg";
import Redis from "ioredis";

const app = express();
app.use(express.json());

const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";
app.use(cors({ origin: CORS_ORIGIN, credentials: true }));

const pool  = new Pool();
const redis = new Redis(process.env.REDIS_URL);
const QUEUE = process.env.QUEUE || "mlce:queue";

// ---- API key middleware (enabled only if API_TOKEN is set) ----
const API_TOKEN = process.env.API_TOKEN || null;
const requireKey = (req, res, next) => {
  if (!API_TOKEN) return next(); // open if not configured
  const key = req.get("x-api-key");
  if (key !== API_TOKEN) return res.status(401).json({ error: "unauthorized" });
  next();
};

// small helper
function parseId(v) {
  const n = Number.parseInt(v, 10);
  if (Number.isNaN(n)) throw new Error("bad id");
  return n;
}

// ---- bootstrap: make sure extra tables exist even if init.sql didn't run them
async function ensureExtraTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS submission_notes (
      id SERIAL PRIMARY KEY,
      submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      note TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_submission_notes_submission_id
      ON submission_notes(submission_id);
  `);
}
ensureExtraTables().catch(e => {
  console.error("[api] failed to ensure tables:", e);
});

// health
app.get("/api/health", (_req, res) => res.json({ ok: true }));

// create assignment with test cases
app.post("/api/assignments", requireKey, async (req, res) => {
  const client = await pool.connect();
  try {
    const { title, testCases } = req.body || {};
    if (!title || !Array.isArray(testCases)) {
      return res.status(400).json({ error: "title and testCases[] required" });
    }

    await client.query("BEGIN");
    const { rows } = await client.query(
      "INSERT INTO assignments(title) VALUES($1) RETURNING id",
      [title]
    );
    const assignmentId = rows[0].id;

    for (const tc of testCases) {
      await client.query(
        `INSERT INTO test_cases(assignment_id,input,expected_output,weight)
         VALUES($1,$2,$3,$4)`,
        [assignmentId, tc.input || "", tc.expected_output, tc.weight || 1]
      );
    }
    await client.query("COMMIT");
    res.status(201).json({ id: assignmentId });
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch {}
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// list test cases
app.get("/api/assignments/:id/testcases", async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { rows } = await pool.query(
      `SELECT id,input,expected_output,weight
         FROM test_cases
        WHERE assignment_id=$1
        ORDER BY id`,
      [id]
    );
    res.json(rows);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// list submissions for an assignment (history)
app.get("/api/assignments/:id/submissions", requireKey, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { rows } = await pool.query(
      `SELECT id, assignment_id, language, status, score, created_at
         FROM submissions
        WHERE assignment_id = $1
        ORDER BY id DESC
        LIMIT 50`,
      [id]
    );
    res.json({ submissions: rows });
  } catch (e) {
    const code = e.message === "bad id" ? 400 : 500;
    res.status(code).json({ error: e.message });
  }
});

// submit code
app.post("/api/submissions", requireKey, async (req, res) => {
  try {
    const { assignmentId, language, code } = req.body || {};
    if (!assignmentId || !language || !code) {
      return res
        .status(400)
        .json({ error: "assignmentId, language, code required" });
    }

    const { rows } = await pool.query(
      `INSERT INTO submissions(assignment_id,language,code,status)
       VALUES($1,$2,$3,'queued') RETURNING id`,
      [assignmentId, String(language).toLowerCase(), code]
    );
    const submissionId = rows[0].id;

    await redis.lpush(QUEUE, JSON.stringify({ submission_id: submissionId }));
    res.status(201).json({ submissionId });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// fetch submission (with results)
app.get("/api/submissions/:id", requireKey, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { rows: subs } = await pool.query(
      "SELECT * FROM submissions WHERE id=$1",
      [id]
    );
    if (!subs.length) return res.status(404).json({ error: "not found" });

    const submission = subs[0];
    const { rows: results } = await pool.query(
      `SELECT r.*, tc.weight
         FROM results r
         JOIN test_cases tc ON tc.id = r.test_case_id
        WHERE r.submission_id=$1
        ORDER BY r.id`,
      [id]
    );
    res.json({ submission, results });
  } catch (e) {
    const code = e.message === "bad id" ? 400 : 500;
    res.status(code).json({ error: e.message });
  }
});

// submission notes
app.get("/api/submissions/:id/notes", requireKey, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const { rows } = await pool.query(
      `SELECT id, submission_id, note, created_at
         FROM submission_notes
        WHERE submission_id = $1
        ORDER BY id DESC`,
      [id]
    );
    res.json({ notes: rows });
  } catch (e) {
    const code = e.message === "bad id" ? 400 : 500;
    res.status(code).json({ error: e.message });
  }
});

app.post("/api/submissions/:id/notes", requireKey, async (req, res) => {
  try {
    const id   = parseId(req.params.id);
    const note = (req.body?.note ?? "").trim();
    if (!note) return res.status(400).json({ error: "note required" });

    const { rows } = await pool.query(
      `INSERT INTO submission_notes (submission_id, note)
       VALUES ($1, $2)
       RETURNING id, submission_id, note, created_at`,
      [id, note]
    );
    res.status(201).json({ ok: true, note: rows[0] });
  } catch (e) {
    const code = e.message === "bad id" ? 400 : 500;
    res.status(code).json({ error: e.message });
  }
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`API listening on :${port}`));
