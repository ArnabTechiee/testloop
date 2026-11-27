import crypto from "node:crypto";
import { pool } from "../db.js";

// ---------- helpers ----------

export function newId(len = 8) {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function newApiKey() {
  return "tl_" + crypto.randomBytes(18).toString("base64url");
}

export class ValidationError extends Error {}

/** Clean up and validate a list of questions coming from Claude or the editor. */
export function normalizeQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new ValidationError("A test needs at least one question.");
  }
  if (questions.length > 100) throw new ValidationError("A test can have at most 100 questions.");

  return questions.map((q, i) => {
    const text = String(q.text ?? q.question ?? "").trim();
    const options = (q.options || []).map((o) => String(o).trim()).filter(Boolean);
    const correct = Number(q.correct ?? q.correct_option_index);

    if (!text) throw new ValidationError(`Question ${i + 1} has no text.`);
    if (options.length < 2 || options.length > 6) {
      throw new ValidationError(`Question ${i + 1} needs 2 to 6 options.`);
    }
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) {
      throw new ValidationError(`Question ${i + 1} has an invalid correct answer index.`);
    }

    return {
      id: q.id || newId(6),
      text,
      options,
      correct,
      explanation: q.explanation ? String(q.explanation).trim() : "",
      topic: q.topic ? String(q.topic).trim() : "",
    };
  });
}

function rowToTest(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    subject: row.subject,
    instructions: row.instructions,
    time_limit_minutes: row.time_limit_minutes,
    questions: row.questions,
    status: row.status,
    parent_test_id: row.parent_test_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
    attempt_count: row.attempt_count !== undefined ? Number(row.attempt_count) : undefined,
    avg_percent: row.avg_percent !== undefined && row.avg_percent !== null ? Number(row.avg_percent) : null,
  };
}

// ---------- workspaces ----------

export async function getWorkspaceByKey(key) {
  if (!key) return null;
  const { rows } = await pool.query("SELECT id, name, api_key FROM workspaces WHERE api_key = $1", [key]);
  return rows[0] || null;
}

export async function createWorkspace(name) {
  const cleanName = String(name || "").trim().slice(0, 80) || "My Coaching";
  const ws = { id: newId(10), name: cleanName, api_key: newApiKey() };
  await pool.query("INSERT INTO workspaces (id, name, api_key) VALUES ($1, $2, $3)", [ws.id, ws.name, ws.api_key]);
  return ws;
}

// ---------- tests ----------

export async function createTest(workspaceId, input) {
  const questions = normalizeQuestions(input.questions);
  const title = String(input.title || "").trim();
  if (!title) throw new ValidationError("A test needs a title.");

  const id = newId(8);
  const { rows } = await pool.query(
    `INSERT INTO tests (id, workspace_id, title, subject, instructions, time_limit_minutes, questions, status, parent_test_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      id,
      workspaceId,
      title,
      input.subject || null,
      input.instructions || null,
      input.time_limit_minutes || null,
      JSON.stringify(questions),
      input.publish ? "published" : "draft",
      input.parent_test_id || null,
    ]
  );
  return rowToTest(rows[0]);
}

export async function listTests(workspaceId) {
  const { rows } = await pool.query(
    `SELECT t.*,
            COUNT(a.id) AS attempt_count,
            ROUND(AVG(a.score * 100.0 / NULLIF(a.total, 0)), 1) AS avg_percent
       FROM tests t
       LEFT JOIN attempts a ON a.test_id = t.id
      WHERE t.workspace_id = $1
      GROUP BY t.id
      ORDER BY t.created_at DESC`,
    [workspaceId]
  );
  return rows.map(rowToTest);
}

export async function getTest(workspaceId, testId) {
  const { rows } = await pool.query("SELECT * FROM tests WHERE id = $1 AND workspace_id = $2", [testId, workspaceId]);
  return rowToTest(rows[0]);
}

export async function updateTest(workspaceId, testId, changes) {
  const existing = await getTest(workspaceId, testId);
  if (!existing) return null;

  const next = {
    title: changes.title !== undefined ? String(changes.title).trim() : existing.title,
    subject: changes.subject !== undefined ? changes.subject : existing.subject,
    instructions: changes.instructions !== undefined ? changes.instructions : existing.instructions,
    time_limit_minutes:
      changes.time_limit_minutes !== undefined ? changes.time_limit_minutes || null : existing.time_limit_minutes,
    questions: changes.questions !== undefined ? normalizeQuestions(changes.questions) : existing.questions,
    status: changes.status !== undefined ? changes.status : existing.status,
  };
  if (!next.title) throw new ValidationError("A test needs a title.");
  if (!["draft", "published", "closed"].includes(next.status)) {
    throw new ValidationError("Status must be draft, published or closed.");
  }

  const { rows } = await pool.query(
    `UPDATE tests
        SET title = $3, subject = $4, instructions = $5, time_limit_minutes = $6,
            questions = $7, status = $8, updated_at = now()
      WHERE id = $1 AND workspace_id = $2
      RETURNING *`,
    [testId, workspaceId, next.title, next.subject, next.instructions, next.time_limit_minutes,
     JSON.stringify(next.questions), next.status]
  );
  return rowToTest(rows[0]);
}

export async function deleteTest(workspaceId, testId) {
  const { rowCount } = await pool.query("DELETE FROM tests WHERE id = $1 AND workspace_id = $2", [testId, workspaceId]);
  return rowCount > 0;
}

// ---------- public (student) side ----------

export async function getPublicTest(testId) {
  const { rows } = await pool.query(
    `SELECT t.*, w.name AS workspace_name FROM tests t JOIN workspaces w ON w.id = t.workspace_id WHERE t.id = $1`,
    [testId]
  );
  const t = rows[0];
  if (!t) return null;
  return {
    id: t.id,
    title: t.title,
    subject: t.subject,
    instructions: t.instructions,
    time_limit_minutes: t.time_limit_minutes,
    status: t.status,
    tutor: t.workspace_name,
    // Never send correct answers to the student before they submit.
    questions: t.questions.map((q) => ({ id: q.id, text: q.text, options: q.options })),
  };
}

export async function submitAttempt(testId, { student_name, answers, duration_seconds }) {
  const { rows } = await pool.query("SELECT * FROM tests WHERE id = $1", [testId]);
  const test = rows[0];
  if (!test) return { error: "not_found" };
  if (test.status !== "published") return { error: "not_open" };

  const name = String(student_name || "").trim().slice(0, 60);
  if (!name) throw new ValidationError("Please enter your name.");

  // answers: { [questionId]: optionIndex }
  const given = answers && typeof answers === "object" ? answers : {};
  let score = 0;
  const review = test.questions.map((q) => {
    const raw = given[q.id];
    const chosen = raw === null || raw === undefined || raw === "" ? null : Number(raw);
    const isCorrect = chosen === q.correct;
    if (isCorrect) score++;
    return {
      id: q.id,
      text: q.text,
      options: q.options,
      chosen,
      correct: q.correct,
      is_correct: isCorrect,
      explanation: q.explanation,
    };
  });

  const cleanAnswers = Object.fromEntries(review.map((r) => [r.id, r.chosen]));
  await pool.query(
    `INSERT INTO attempts (test_id, student_name, answers, score, total, duration_seconds)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [testId, name, JSON.stringify(cleanAnswers), score, test.questions.length,
     Number.isFinite(Number(duration_seconds)) ? Math.round(Number(duration_seconds)) : null]
  );

  return { score, total: test.questions.length, review };
}

// ---------- results / analytics ----------

export async function getResults(workspaceId, testId) {
  const test = await getTest(workspaceId, testId);
  if (!test) return null;

  const { rows: attempts } = await pool.query(
    "SELECT * FROM attempts WHERE test_id = $1 ORDER BY created_at ASC",
    [testId]
  );

  const n = attempts.length;
  const percents = attempts.map((a) => (a.total ? (a.score * 100) / a.total : 0));
  const round = (x) => Math.round(x * 10) / 10;

  const questions = test.questions.map((q, index) => {
    const counts = q.options.map(() => 0);
    let answered = 0;
    let correct = 0;
    for (const a of attempts) {
      const chosen = a.answers[q.id];
      if (chosen === null || chosen === undefined) continue;
      answered++;
      if (counts[chosen] !== undefined) counts[chosen]++;
      if (chosen === q.correct) correct++;
    }
    let commonWrong = null;
    counts.forEach((c, i) => {
      if (i !== q.correct && c > 0 && (!commonWrong || c > commonWrong.count)) {
        commonWrong = { option_index: i, option: q.options[i], count: c };
      }
    });
    return {
      number: index + 1,
      id: q.id,
      text: q.text,
      topic: q.topic || null,
      options: q.options,
      correct_option: q.options[q.correct],
      option_counts: counts,
      percent_correct: n ? round((correct * 100) / n) : null,
      skipped: n - answered,
      most_common_wrong_answer: commonWrong,
    };
  });

  const topicMap = {};
  for (const q of questions) {
    const key = q.topic || "General";
    topicMap[key] ??= { topic: key, questions: 0, pctSum: 0 };
    topicMap[key].questions++;
    topicMap[key].pctSum += q.percent_correct ?? 0;
  }
  const topics = Object.values(topicMap)
    .map((t) => ({ topic: t.topic, questions: t.questions, percent_correct: n ? round(t.pctSum / t.questions) : null }))
    .sort((a, b) => (a.percent_correct ?? 0) - (b.percent_correct ?? 0));

  const leaderboard = attempts
    .map((a) => ({
      student_name: a.student_name,
      score: a.score,
      total: a.total,
      percent: a.total ? round((a.score * 100) / a.total) : 0,
      duration_seconds: a.duration_seconds,
      submitted_at: a.created_at,
    }))
    .sort((a, b) => b.percent - a.percent || (a.duration_seconds ?? 1e9) - (b.duration_seconds ?? 1e9));

  return {
    test: { id: test.id, title: test.title, subject: test.subject, status: test.status, question_count: test.questions.length },
    summary: {
      attempts: n,
      average_percent: n ? round(percents.reduce((s, x) => s + x, 0) / n) : null,
      highest_percent: n ? round(Math.max(...percents)) : null,
      lowest_percent: n ? round(Math.min(...percents)) : null,
    },
    weakest_topics: topics.filter((t) => t.percent_correct !== null && t.percent_correct < 60).map((t) => t.topic),
    topics,
    questions,
    leaderboard,
  };
}
