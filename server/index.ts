import express from "express";
import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import cors from "cors";
import plantRoutes from "./routes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = createServer(app);

  app.use(cors({ origin: "*" }));
  // Images travel as multipart/form-data through multer (15 MB cap in routes.ts).
  // JSON bodies only carry chat messages and sync payloads — 2 MB is ample and
  // stops 50 MB JSON bodies from being buffered into memory per request.
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ limit: "2mb", extended: true }));

  app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
  });

  const staticPath =
    process.env.NODE_ENV === "production"
      ? path.resolve(__dirname, "public")
      : path.resolve(__dirname, "..", "dist", "public");

  app.use(express.static(staticPath));
  app.use("/api", plantRoutes);

  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      version: "2.0.0",
      services: { ai: "OpenRouter (Gemma 4 31B)", vision: "OpenRouter Vision", languages: 25 },
      timestamp: new Date().toISOString(),
    });
  });

  // Unknown /api paths must answer JSON, not the SPA index.html
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Unknown API endpoint" });
  });

  app.get("*", (_req, res) => {
    res.sendFile(path.join(staticPath, "index.html"));
  });

  // Global error handler: multer limits, malformed JSON, and anything a route
  // throws synchronously end up here as JSON instead of an HTML stack trace.
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.name === "MulterError") {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      res.status(status).json({ error: `Upload rejected: ${err.message}` });
      return;
    }
    if (err?.type === "entity.too.large") {
      res.status(413).json({ error: "Request body too large" });
      return;
    }
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Malformed JSON body" });
      return;
    }
    console.error("[server] Unhandled error:", err);
    res.status(500).json({ error: "Internal server error" });
  });

  const port = process.env.PORT || 7171;

  server.listen(port, () => {
    console.log(`
╔══════════════════════════════════════╗
║   🌿 FloraIQ — Nature Intelligence  ║
║   Powered by OpenRouter AI           ║
╚══════════════════════════════════════╝

✓ Server: http://localhost:${port}
✓ AI: OpenRouter (Gemma 4 31B + Vision)
✓ Languages: 25+
`);
  });

  process.on("SIGTERM", () => {
    server.close(() => process.exit(0));
  });

  // A rejected promise from a background task (e.g. a fire-and-forget Supabase
  // insert) must not bring the whole server down.
  process.on("unhandledRejection", (reason) => {
    console.error("[server] Unhandled promise rejection:", reason);
  });
}

startServer().catch(console.error);
