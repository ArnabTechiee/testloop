import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as store from "./lib/store.js";

const questionSchema = z.object({
  text: z.string().describe("The question text"),
  options: z.array(z.string()).min(2).max(6).describe("Answer options, 2 to 6 of them"),
  correct_option_index: z.number().int().min(0).describe("0-based index of the correct option in `options`"),
  explanation: z.string().optional().describe("Short explanation shown to the student after they submit"),
  topic: z.string().optional().describe("Sub-topic this question tests, e.g. 'Trigonometric identities'. Used for weak-topic analysis."),
});

function ok(data) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}
function fail(message) {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Builds an MCP server bound to one tutor workspace. */
export function buildMcpServer(workspace, baseUrl) {
  const server = new McpServer({ name: "testloop", version: "1.0.0" });

  const links = (t) => ({
    edit_url: `${baseUrl}/tests/${t.id}`,
    student_link: `${baseUrl}/t/${t.id}`,
  });

  server.registerTool(
    "create_test",
    {
      title: "Create test",
      description:
        "Create a multiple-choice test in the tutor's TestLoop workspace. Write the questions yourself, tag each with a topic, " +
        "and include a short explanation. The test is saved as a draft unless publish is true. Returns the edit link for the " +
        "tutor and the shareable student link. Use parent_test_id when this is a follow-up/retest based on an earlier test's results.",
      inputSchema: {
        title: z.string().describe("Test title, e.g. 'Class 10 Trigonometry – Unit Test 1'"),
        subject: z.string().optional().describe("Subject, e.g. 'Maths'"),
        instructions: z.string().optional().describe("Instructions shown to students before they start"),
        time_limit_minutes: z.number().int().min(1).max(300).optional().describe("Optional time limit in minutes"),
        questions: z.array(questionSchema).min(1).max(100),
        publish: z.boolean().optional().describe("Publish immediately so students can take it. Default false (draft)."),
        parent_test_id: z.string().optional().describe("ID of the earlier test this one follows up on"),
      },
    },
    async (args) => {
      try {
        const test = await store.createTest(workspace.id, args);
        return ok({
          message: `Created "${test.title}" with ${test.questions.length} questions (${test.status}).`,
          test_id: test.id,
          status: test.status,
          ...links(test),
          next_step:
            test.status === "draft"
              ? "The tutor can review and edit it at edit_url, then publish it and share student_link."
              : "Share student_link with students.",
        });
      } catch (e) {
        return fail(e instanceof store.ValidationError ? e.message : "Could not create the test.");
      }
    }
  );

  server.registerTool(
    "list_tests",
    {
      title: "List tests",
      description: "List all tests in the tutor's workspace with status, number of attempts and average score.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      const tests = await store.listTests(workspace.id);
      return ok(
        tests.map((t) => ({
          test_id: t.id,
          title: t.title,
          subject: t.subject,
          status: t.status,
          questions: t.questions.length,
          attempts: t.attempt_count,
          average_percent: t.avg_percent,
          follow_up_of: t.parent_test_id,
          created_at: t.created_at,
          ...links(t),
        }))
      );
    }
  );

  server.registerTool(
    "get_test",
    {
      title: "Get test",
      description: "Get the full content of one test, including every question, its options and correct answer.",
      inputSchema: { test_id: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ test_id }) => {
      const t = await store.getTest(workspace.id, test_id);
      if (!t) return fail(`No test with id ${test_id}.`);
      return ok({
        ...t,
        questions: t.questions.map((q) => ({
          id: q.id,
          text: q.text,
          options: q.options,
          correct_option_index: q.correct,
          explanation: q.explanation,
          topic: q.topic,
        })),
        ...links(t),
      });
    }
  );

  server.registerTool(
    "get_test_results",
    {
      title: "Get test results",
      description:
        "Get live results for a test: number of attempts, average/high/low score, accuracy per question and per topic, " +
        "the most common wrong answer for each question, weakest topics, and a leaderboard of students. Use this to " +
        "analyse how the class did and to design a follow-up test on the weak topics.",
      inputSchema: { test_id: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ test_id }) => {
      const r = await store.getResults(workspace.id, test_id);
      if (!r) return fail(`No test with id ${test_id}.`);
      return ok(r);
    }
  );

  server.registerTool(
    "update_test",
    {
      title: "Update test",
      description:
        "Update a test. Any field you pass replaces the old value. Passing `questions` replaces the whole question list. " +
        "Set status to 'published' to open it to students, or 'closed' to stop accepting attempts.",
      inputSchema: {
        test_id: z.string(),
        title: z.string().optional(),
        subject: z.string().optional(),
        instructions: z.string().optional(),
        time_limit_minutes: z.number().int().min(1).max(300).optional(),
        questions: z.array(questionSchema).min(1).max(100).optional(),
        status: z.enum(["draft", "published", "closed"]).optional(),
      },
    },
    async ({ test_id, ...changes }) => {
      try {
        const t = await store.updateTest(workspace.id, test_id, changes);
        if (!t) return fail(`No test with id ${test_id}.`);
        return ok({ message: `Updated "${t.title}" (${t.status}).`, test_id: t.id, status: t.status, ...links(t) });
      } catch (e) {
        return fail(e instanceof store.ValidationError ? e.message : "Could not update the test.");
      }
    }
  );

  return server;
}
