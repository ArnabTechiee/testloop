# TestLoop

**Claude writes the test. TestLoop runs it.**

| | |
|---|---|
| 🌐 **Live app** | https://testloop.onrender.com |
| 🔑 **Demo login (access key)** | `volopay-demo-2026` |
| 🔌 **MCP URL** | `https://testloop.onrender.com/mcp/volopay-demo-2026` |
| 🎥 **Demo video** | <video link> |

TestLoop is a test platform for coaching tutors. The tutor's own Claude creates tests through MCP. TestLoop
hosts them, students take them on their phones, the app grades them, and Claude reads the results back
to write a follow-up test on the topics the class got wrong.

There is no AI inside TestLoop: no OpenAI, Anthropic or other AI keys. The tutor's Claude plan pays for the
thinking; TestLoop only pays for hosting.

## Why TestLoop, and not just Claude?
Claude can write a great test, but it can't:
- host it on a link that 40 students open on their phones
- grade every submission and keep the results after the chat ends
- show the tutor a live leaderboard and per-topic accuracy

TestLoop does all of that. Then it hands the results **back** to Claude, so the next test targets exactly what the class got wrong.

## How it works
1. **Claude → `create_test`**: writes questions, options, answers, explanations and topic tags.
2. **Tutor**: edits the test in the dashboard, publishes it and shares the student link (e.g. on WhatsApp).
3. **Students**: take the test at `/t/:id` with no login or app. It's auto-graded, with explanations.
4. **Claude → `get_test_results`**: gets per-topic accuracy, common wrong answers and weak topics, then calls `create_test` with `parent_test_id` to make a follow-up test.

## Try it in 2 minutes
1. In Claude, go to **Customize → Connectors → Add → Custom → Web**.
2. Name it `TestLoop`, paste the URL below, choose **No sign-in** and click **Add**.
   ```
   https://testloop.onrender.com/mcp/volopay-demo-2026
   ```
3. In a new chat, turn on TestLoop from **+ → Connectors** and ask:
   > Make a 10-question test on Class 10 trigonometry, medium difficulty, and publish it on TestLoop.
4. Open https://testloop.onrender.com and log in with `volopay-demo-2026`. The test is on the dashboard.
5. Edit a question, open the student link on your phone and take the test. Results update live.
6. Back in Claude, ask:
   > How did my class do on it? Make a follow-up test on the topics they got wrong.

> The app runs on Render's free tier. If it has been idle, the first request can take up to a minute.

## MCP tools
| Tool | What it does |
|---|---|
| `create_test` | Create a test (draft or published) |
| `list_tests` | List tests with attempts and average score |
| `get_test` | Full content of one test |
| `get_test_results` | Live analytics: per question, per topic, common wrong answers, leaderboard |
| `update_test` | Edit fields or questions, publish or close |

MCP endpoint: `POST /mcp/<access-key>` (streamable HTTP, stateless). Each tutor workspace gets its own key.

## Features
- **Tutor dashboard:** live list of tests, attempts and average scores
- **Editor:** edit questions and options, mark the correct answer, reorder, add topics and explanations, publish or close
- **Student page:** mobile-friendly, optional timer with auto-submit, instant score and answer review
- **Results:** class average, high/low, accuracy by topic, weak-topic alert, per-question answer breakdown, leaderboard
- **Follow-up tests:** linked to the original test with a ↻ badge

## Project structure
```
server.js       Express app: pages, REST API, MCP endpoint
mcp.js          MCP server and tool definitions
db.js           Postgres connection and schema
lib/store.js    Data logic: tests, grading, analytics
public/         Landing page, dashboard, editor/results, student page
```

## Run locally
```bash
npm install
cp .env.example .env   # fill in DATABASE_URL and DEMO_KEY
npm run dev
```
Open http://localhost:3000 and log in with your `DEMO_KEY`.

## Stack
Node.js · Express · Model Context Protocol SDK · PostgreSQL · vanilla JS frontend · Render