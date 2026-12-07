#!/usr/bin/env node
import http from "node:http";
import { ensureDataLayout, codeRoot, dataRoot, portalsPath, pipelinePath } from "./paths.mjs";
import {
  listPortals,
  upsertPortal,
  setPortalEnabled,
  bulkSetEnabled,
  deletePortal,
  updateFilters,
  importPortalsCatalog,
} from "./portals.mjs";
import { listInbox, updateInboxItem, clearInbox } from "./inbox.mjs";
import { runScan, listScanHistory } from "./scan-runner.mjs";
import { handleLogoRequest } from "./logo.mjs";
import { dbInfo } from "./db.mjs";

const PORT = Number(process.env.PROJECT_X_BRIDGE_PORT || 1470);
const HOST = "127.0.0.1";

function send(res, status, body, headers = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type":
      typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...headers,
  });
  res.end(payload);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function notFound(res) {
  send(res, 404, { error: "Not found" });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      send(res, 204, "");
      return;
    }

    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    const path = url.pathname;

    if (req.method === "GET" && path === "/api/health") {
      const layout = await ensureDataLayout();
      send(res, 200, {
        ok: true,
        ...layout,
        codeRoot: codeRoot(),
        dataRoot: dataRoot(),
        portals: portalsPath(),
        pipeline: pipelinePath(),
        database: dbInfo(),
      });
      return;
    }

    if (req.method === "GET" && path === "/api/logo") {
      const result = await handleLogoRequest({
        company: url.searchParams.get("company") || "",
        domain: url.searchParams.get("domain") || "",
      });
      if (result.status === 200 && result.body) {
        res.writeHead(200, {
          "Content-Type": result.contentType || "image/png",
          "Cache-Control": "public, max-age=604800",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(result.body);
        return;
      }
      send(res, result.status || 404, result.message || "no logo");
      return;
    }

    if (req.method === "GET" && path === "/api/portals") {
      send(res, 200, await listPortals());
      return;
    }

    if (req.method === "POST" && path === "/api/portals/import") {
      const body = await readJson(req);
      send(res, 200, await importPortalsCatalog(body));
      return;
    }

    if (req.method === "POST" && path === "/api/portals") {
      const body = await readJson(req);
      send(res, 200, await upsertPortal(body));
      return;
    }

    if (req.method === "PATCH" && path === "/api/portals/enabled") {
      const body = await readJson(req);
      send(res, 200, await setPortalEnabled(body));
      return;
    }

    if (req.method === "PATCH" && path === "/api/portals/bulk-enabled") {
      const body = await readJson(req);
      send(res, 200, await bulkSetEnabled(body));
      return;
    }

    if (req.method === "DELETE" && path === "/api/portals") {
      const body = await readJson(req);
      send(res, 200, await deletePortal(body));
      return;
    }

    if (req.method === "PUT" && path === "/api/portals/filters") {
      const body = await readJson(req);
      send(res, 200, await updateFilters(body));
      return;
    }

    if (req.method === "GET" && path === "/api/inbox") {
      const includeDone = url.searchParams.get("includeDone") === "1";
      send(res, 200, { jobs: await listInbox({ includeDone }) });
      return;
    }

    if (req.method === "POST" && path === "/api/inbox") {
      const body = await readJson(req);
      send(res, 200, await updateInboxItem(body));
      return;
    }

    if (req.method === "DELETE" && path === "/api/inbox") {
      send(res, 200, await clearInbox());
      return;
    }

    if (req.method === "GET" && path === "/api/scan/history") {
      const limit = url.searchParams.get("limit");
      send(res, 200, await listScanHistory({ limit: limit ? Number(limit) : 20 }));
      return;
    }

    if (req.method === "POST" && path === "/api/scan") {
      const body = await readJson(req);
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      const writeEvent = (event, data) => {
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      };
      writeEvent("status", { phase: "starting" });
      try {
        const result = await runScan({
          dryRun: Boolean(body.dryRun),
          company: body.company || undefined,
          since: body.since,
          verify: Boolean(body.verify),
          postedAfter: body.postedAfter || undefined,
          postedBefore: body.postedBefore || undefined,
          headedFallback: Boolean(body.headedFallback),
          throttle: body.throttle,
          includeBlacklisted: Boolean(body.includeBlacklisted),
          rediscover404: Boolean(body.rediscover404),
          quiet: Boolean(body.quiet),
          json: true,
          onLine: (stream, line) => writeEvent("log", { stream, line }),
        });
        writeEvent("done", {
          exitCode: result.exitCode,
          receipt: result.receipt,
        });
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err) });
      }
      res.end();
      return;
    }

    notFound(res);
  } catch (err) {
    send(res, 500, { error: err?.message || String(err) });
  }
});

await ensureDataLayout();

server.on("error", async (err) => {
  if (err?.code !== "EADDRINUSE") {
    console.error(err);
    process.exit(1);
  }
  // Another bridge already owns the port — reuse it so `npm start` still works.
  try {
    const res = await fetch(`http://${HOST}:${PORT}/api/health`);
    if (!res.ok) throw new Error(`health ${res.status}`);
    const body = await res.json();
    console.log(`Project X bridge already running on http://${HOST}:${PORT}`);
    console.log(`  code: ${body.codeRoot || codeRoot()}`);
    console.log(`  data: ${body.dataRoot || dataRoot()}`);
    console.log("  (reusing it; this process stays idle until you stop npm)");
    // A bare Promise does not keep Node's event loop alive — hold a timer.
    setInterval(() => {}, 1 << 30);
  } catch (e) {
    console.error(`Port ${PORT} in use but health check failed:`, e?.message || e);
    process.exit(1);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Project X bridge on http://${HOST}:${PORT}`);
  console.log(`  code: ${codeRoot()}`);
  console.log(`  data: ${dataRoot()}`);
});
