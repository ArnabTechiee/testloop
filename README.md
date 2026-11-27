# TestLoop

**Claude writes the test. TestLoop runs it.**

TestLoop is a test platform for coaching tutors. The tutor's own Claude creates tests through MCP. TestLoop
hosts them, students take them on their phones, the app grades them, and Claude reads the results back
to write a follow-up test on the topics the class got wrong.

There is no AI inside TestLoop: no OpenAI, Anthropic or other AI keys.

## How it works
1. **Claude → `create_test`**: writes questions, options, answers, explanations and topic tags.
2. **Tutor**: edits the test in the dashboard, publishes it and shares the student link.
3. **Students**: take the test at `/t/:id` with no login. It's auto-graded with explanations.
4. **Claude → `get_test_results`**: per-topic accuracy, common wrong answers, weak topics → `create_test` with `parent_test_id` for the follow-up.

## MCP tools
| Tool | What it does |
|---|---|
| `create_test` | Create a test (draft or published) |
| `list_tests` | List tests with attempts and average score |
| `get_test` | Full content of one test |
| `get_test_results` | Live analytics: per question, per topic, leaderboard |
| `update_test` | Edit fields/questions, publish or close |

MCP endpoint: `POST /mcp/<access-key>` (streamable HTTP, stateless).

## Connect to Claude
1. Claude → **Settings → Connectors → Add custom connector**
2. Name: `TestLoop`, URL: `https://<your-app>.onrender.com/mcp/<access-key>`
3. In a chat, enable TestLoop from **+ → Connectors** and ask:
   *"Make a 10-question test on Class 10 trigonometry and publish it on TestLoop."*

## Run locally
```bash
npm install
cp .env.example .env   # fill in DATABASE_URL
npm run dev
```

## Stack
Node.js · Express · Model Context Protocol SDK · PostgreSQL · vanilla JS frontend · Render
