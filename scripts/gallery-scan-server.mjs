import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { makeAnalyzer } from "./gallery-scan-analyze.mjs";

const mode = process.argv.includes("--codex") ? "codex" : "ollama";
const standalone = !process.argv.includes("--no-open");
const root = fileURLToPath(new URL("../", import.meta.url));
const path = "/scripts/gallery-scan.html";
const port = 5189;
const origin = `http://localhost:${port}`;
const token = randomBytes(32).toString("hex");
const analyzer = makeAnalyzer(mode);
const html = await readFile(new URL("./gallery-scan.html", import.meta.url), "utf8");
let busy = false;

function send(res, status, value) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

async function handle(req, res, next) {
  const route = req.url?.split("?")[0];
  if (req.headers.host !== `localhost:${port}`) return send(res, 403, { error: "Use the scanner's localhost address." });
  if (route === path && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(html.replace("__SCAN_TOKEN__", token).replace("__SCAN_MODE__", mode));
    return;
  }
  if (!route?.startsWith("/__gallery_scan/")) return next();
  if (req.method !== "POST" || req.headers.origin !== origin || req.headers["x-gallery-scan-token"] !== token) {
    return send(res, 403, { error: "Open the scanner from its launcher." });
  }
  if (busy) return send(res, 409, { error: "A scan request is already running." });
  if (route === "/__gallery_scan/close") {
    res.once("finish", () => void shutdown());
    send(res, 200, {});
    return;
  }
  busy = true;
  try {
    if (route === "/__gallery_scan/prepare") {
      await analyzer.prepare();
      send(res, 200, {});
    } else if (route === "/__gallery_scan/analyze") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 100_000) throw new Error("Scan request is too large.");
      }
      const job = JSON.parse(body);
      await analyzer.prepare();
      send(res, 200, { tags: await analyzer.analyze(job) });
    } else send(res, 404, { error: "Unknown scanner action." });
  } catch (error) {
    send(res, 422, { error: error instanceof Error ? error.message : "Scan failed." });
  } finally {
    busy = false;
  }
}

const cacheDir = await mkdtemp(join(tmpdir(), "gallery-scan-vite-"));
const server = await createServer({
  configFile: false, root, envDir: root, appType: "mpa", publicDir: false, cacheDir,
  optimizeDeps: { entries: ["scripts/gallery-scan.html"] },
  server: { host: "127.0.0.1", port, strictPort: true, hmr: false, cors: false },
  plugins: [{
    name: "local-gallery-scan",
    configureServer(vite) { vite.middlewares.use((req, res, next) => void handle(req, res, next)); },
  }],
});
async function shutdown() {
  analyzer.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
try {
  await server.listen();
  console.log(`Gallery Tag Scanner (${mode}): ${origin}${path}`);
  console.log("Keep this window open until the scan finishes.");
  if (standalone && process.platform === "win32") {
    execFile("rundll32.exe", ["url.dll,FileProtocolHandler", origin + path], { windowsHide: true });
  }
} catch (error) {
  await shutdown();
  throw error;
}
