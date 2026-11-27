import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { pool, initDb } from "./db.js";
import * as store from "./lib/store.js";
import { buildMcpServer } from "./mcp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set("trust proxy", true);
app.use(express.json({ limit: "2mb" }));

const baseUrlOf = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");

// ---------- health ----------
app.get("/health", async (req, res) => {
  const result = await pool.query("SELECT now() AS time");
  res.json({ ok: true, dbTime: result.rows[0].time });
});

// ---------- MCP endpoint (one URL per tutor workspace) ----------
app.post("/mcp/:key", async (req, res) => {
  try {
    const workspace = await store.getWorkspaceByKey(req.params.key);
    if (!workspace) {
      return res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "Invalid TestLoop key" }, id: null });
    }
    const server = buildMcpServer(workspace, baseUrlOf(req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); // stateless
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("MCP error:", err);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  }
});
const mcpMethodNotAllowed = (req, res) =>
  res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
app.get("/mcp/:key", (req, res) => {
  // A person opening the link in a browser gets a friendly page; MCP clients still get 405.
  if ((req.get("accept") || "").includes("text/html")) {
    return res.sendFile(path.join(__dirname, "public", "mcp-info.html"));
  }
  mcpMethodNotAllowed(req, res);
});
app.delete("/mcp/:key", mcpMethodNotAllowed);

// ---------- tutor API (needs x-api-key header) ----------
async function requireWorkspace(req, res, next) {
  const ws = await store.getWorkspaceByKey(req.get("x-api-key"));
  if (!ws) return res.status(401).json({ error: "Invalid access key" });
  req.workspace = ws;
  next();
}

function handleError(res, err) {
  if (err instanceof store.ValidationError) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
}

app.post("/api/workspaces", async (req, res) => {
  try {
    const ws = await store.createWorkspace(req.body?.name);
    res.status(201).json({ ...ws, mcp_url: `${baseUrlOf(req)}/mcp/${ws.api_key}` });
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/api/me", requireWorkspace, (req, res) => {
  const ws = req.workspace;
  res.json({ id: ws.id, name: ws.name, mcp_url: `${baseUrlOf(req)}/mcp/${ws.api_key}` });
});

app.get("/api/tests", requireWorkspace, async (req, res) => {
  try {
    res.json(await store.listTests(req.workspace.id));
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/api/tests", requireWorkspace, async (req, res) => {
  try {
    res.status(201).json(await store.createTest(req.workspace.id, req.body || {}));
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/api/tests/:id", requireWorkspace, async (req, res) => {
  try {
    const t = await store.getTest(req.workspace.id, req.params.id);
    if (!t) return res.status(404).json({ error: "Test not found" });
    res.json(t);
  } catch (err) {
    handleError(res, err);
  }
});

app.put("/api/tests/:id", requireWorkspace, async (req, res) => {
  try {
    const t = await store.updateTest(req.workspace.id, req.params.id, req.body || {});
    if (!t) return res.status(404).json({ error: "Test not found" });
    res.json(t);
  } catch (err) {
    handleError(res, err);
  }
});

app.delete("/api/tests/:id", requireWorkspace, async (req, res) => {
  try {
    const okDel = await store.deleteTest(req.workspace.id, req.params.id);
    if (!okDel) return res.status(404).json({ error: "Test not found" });
    res.status(204).end();
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/api/tests/:id/results", requireWorkspace, async (req, res) => {
  try {
    const r = await store.getResults(req.workspace.id, req.params.id);
    if (!r) return res.status(404).json({ error: "Test not found" });
    res.json(r);
  } catch (err) {
    handleError(res, err);
  }
});

// ---------- student API (public) ----------
app.get("/api/public/tests/:id", async (req, res) => {
  try {
    const t = await store.getPublicTest(req.params.id);
    if (!t) return res.status(404).json({ error: "Test not found" });
    res.json(t);
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/api/public/tests/:id/attempts", async (req, res) => {
  try {
    const result = await store.submitAttempt(req.params.id, req.body || {});
    if (result.error === "not_found") return res.status(404).json({ error: "Test not found" });
    if (result.error === "not_open") return res.status(403).json({ error: "This test is not open right now." });
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err);
  }
});

// ---------- pages ----------
const page = (file) => (req, res) => res.sendFile(path.join(__dirname, "public", file));
app.use("/static", express.static(path.join(__dirname, "public")));
app.get("/favicon.ico", (req, res) => res.status(204).end());
app.get("/", page("index.html"));
app.get("/dashboard", page("dashboard.html"));
app.get("/tests/:id", page("test.html"));
app.get("/t/:id", page("take.html"));

const PORT = process.env.PORT || 3000;
initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`TestLoop running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("Database init failed:", err.message);
    process.exit(1);
  });
