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
import {
  listInbox,
  updateInboxItem,
  clearInbox,
  verifyInboxJobs,
} from "./inbox.mjs";
import {
  runScan,
  listScanHistory,
  getScanHistoryRun,
  cancelActiveScan,
  getActiveScan,
  getScanSession,
  SCAN_TYPES,
} from "./scan-runner.mjs";
import { listRunningActivities } from "./running.mjs";
import { handleLogoRequest } from "./logo.mjs";
import { getJobDetail } from "./job-details.mjs";
import {
  dbInfo,
  listInboxJobs,
  setJobStatus,
  jobStatusCounts,
  listActivity,
} from "./db.mjs";
import {
  getProfileState,
  setProfile,
  completeOnboarding,
  resetOnboarding,
} from "./profile.mjs";
import {
  listCompanies,
  getCompany,
  upsertCompany,
  setCompanyBlacklist,
  importCompassCompanies,
  getTrackingDefaults,
  setTrackingDefaults,
  checkApplyCaps,
  ensureCompanyForName,
} from "./companies.mjs";
import {
  listSchedules,
  upsertSchedule,
  deleteSchedule,
  runDueSchedules,
  runSchedule,
  startSchedulePoller,
} from "./schedules.mjs";
import {
  captureJob,
  importLinkedInAlert,
  runLivenessCheck,
  detectReposts,
  validatePortals,
  verifyPortals,
  portalHealthSummary,
  scanYieldSummary,
} from "./discovery.mjs";
import {
  evaluateJob,
  getEvaluation,
  getEvaluateSettings,
  setEvaluateSettings,
} from "./evaluate.mjs";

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

function sse(res) {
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
  return writeEvent;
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
        scanTypes: SCAN_TYPES,
        activeScan: getActiveScan(),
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

    if (req.method === "POST" && path === "/api/portals/validate") {
      send(res, 200, await validatePortals());
      return;
    }

    if (req.method === "POST" && path === "/api/portals/verify") {
      send(res, 200, await verifyPortals());
      return;
    }

    if (req.method === "GET" && path === "/api/portals/health") {
      send(res, 200, portalHealthSummary());
      return;
    }

    if (req.method === "GET" && path === "/api/inbox") {
      const includeDone = url.searchParams.get("includeDone") === "1";
      const status = url.searchParams.get("status") || undefined;
      send(res, 200, {
        jobs: status
          ? listInboxJobs({ status })
          : await listInbox({ includeDone }),
        counts: jobStatusCounts(),
      });
      return;
    }

    if (req.method === "GET" && path === "/api/jobs") {
      await ensureDataLayout();
      const status = url.searchParams.get("status") || undefined;
      send(res, 200, {
        jobs: listInboxJobs(status ? { status } : { includeDone: true }),
        counts: jobStatusCounts(),
      });
      return;
    }

    if (req.method === "GET" && /^\/api\/jobs\/\d+\/detail$/.test(path)) {
      await ensureDataLayout();
      const id = Number(path.split("/")[3]);
      try {
        const detail = await getJobDetail(id, {
          refresh: url.searchParams.get("refresh") === "1",
        });
        send(res, 200, { detail });
      } catch (err) {
        if (err?.status === 404) {
          send(res, 404, { error: "Job not found" });
          return;
        }
        throw err;
      }
      return;
    }

    if (req.method === "PATCH" && path.startsWith("/api/jobs/") && path.endsWith("/status")) {
      await ensureDataLayout();
      const id = Number(path.split("/")[3]);
      const body = await readJson(req);
      const toStatus = body.status;
      if (toStatus === "applied") {
        const job = listInboxJobs({ includeDone: true }).find((j) => j.id === id);
        const caps = checkApplyCaps(job?.company || "", { force: Boolean(body.force) });
        if (!caps.ok) {
          send(res, 409, { error: caps.reason, company: caps.company });
          return;
        }
        if (job?.company) ensureCompanyForName(job.company);
      }
      const job = await setJobStatus(id, toStatus, {
        note: body.note,
        force: Boolean(body.force),
      });
      send(res, 200, { job, counts: jobStatusCounts() });
      return;
    }

    if (req.method === "POST" && path === "/api/inbox/verify") {
      const body = await readJson(req);
      const urls = Array.isArray(body?.urls)
        ? body.urls.filter((u) => typeof u === "string")
        : undefined;
      try {
        send(res, 200, await verifyInboxJobs({ urls }));
      } catch (err) {
        if (err?.code === "VERIFY_BUSY") {
          send(res, 409, { error: err.message });
          return;
        }
        throw err;
      }
      return;
    }

    if (req.method === "GET" && path === "/api/activity/running") {
      send(res, 200, { running: listRunningActivities() });
      return;
    }

    if (req.method === "GET" && path === "/api/activity") {
      await ensureDataLayout();
      const before = url.searchParams.get("before");
      send(
        res,
        200,
        listActivity({
          kind: url.searchParams.get("kind") || undefined,
          q: url.searchParams.get("q") || undefined,
          before: before ? Number(before) : undefined,
          limit: Number(url.searchParams.get("limit")) || 50,
        }),
      );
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

    if (req.method === "GET" && path === "/api/profile") {
      await ensureDataLayout();
      send(res, 200, getProfileState());
      return;
    }

    if (req.method === "PUT" && path === "/api/profile") {
      await ensureDataLayout();
      const body = await readJson(req);
      const profile = setProfile(body?.profile ?? body);
      send(res, 200, {
        profile,
        onboardingCompleted: getProfileState().onboardingCompleted,
      });
      return;
    }

    if (req.method === "POST" && path === "/api/onboarding/complete") {
      await ensureDataLayout();
      send(res, 200, completeOnboarding());
      return;
    }

    if (req.method === "POST" && path === "/api/onboarding/reset") {
      await ensureDataLayout();
      send(res, 200, resetOnboarding());
      return;
    }

    if (req.method === "GET" && path === "/api/scan/history") {
      const limit = url.searchParams.get("limit");
      send(res, 200, await listScanHistory({ limit: limit ? Number(limit) : 20 }));
      return;
    }

    if (req.method === "GET" && path.startsWith("/api/scan/history/")) {
      const id = path.slice("/api/scan/history/".length);
      const result = await getScanHistoryRun(id);
      if (!result.run) {
        send(res, 404, { error: "Scan run not found" });
        return;
      }
      send(res, 200, result);
      return;
    }

    if (req.method === "GET" && path === "/api/scan/active") {
      send(res, 200, {
        active: getActiveScan(),
        session: getScanSession(),
      });
      return;
    }

    if (req.method === "POST" && path === "/api/scan/cancel") {
      send(res, 200, cancelActiveScan());
      return;
    }

    if (req.method === "GET" && path === "/api/scan/yield") {
      send(res, 200, scanYieldSummary());
      return;
    }

    if (req.method === "POST" && path === "/api/scan") {
      const body = await readJson(req);
      // Keep the scan alive if the SSE client drops (HMR/remount/navigation).
      // Explicit cancel is the only way to stop it.
      let clientGone = false;
      req.on("close", () => {
        clientGone = true;
      });
      const rawWrite = sse(res);
      const writeEvent = (event, data) => {
        if (clientGone) return;
        try {
          rawWrite(event, data);
        } catch {
          clientGone = true;
        }
      };
      writeEvent("status", { phase: "starting" });
      try {
        const seeds = Array.isArray(body.seeds)
          ? body.seeds.map(String).filter(Boolean)
          : undefined;
        const result = await runScan({
          scanType: body.scanType || "portals",
          dryRun: Boolean(body.dryRun),
          company: body.company || undefined,
          since: body.since,
          limit: body.limit,
          shuffle: body.shuffle,
          seeds,
          liveness: Boolean(body.liveness),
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
          onOffer: (payload) => writeEvent("offer", payload),
        });
        writeEvent("done", {
          exitCode: result.exitCode,
          receipt: result.receipt,
          scanType: result.scanType,
          offers: getScanSession()?.offers || [],
          counts: (() => {
            try {
              return jobStatusCounts();
            } catch {
              return null;
            }
          })(),
        });
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err) });
      }
      if (!clientGone) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
      }
      return;
    }

    if (req.method === "GET" && path === "/api/schedules") {
      send(res, 200, { schedules: await listSchedules() });
      return;
    }

    if (req.method === "POST" && path === "/api/schedules") {
      const body = await readJson(req);
      send(res, 200, { schedule: await upsertSchedule(body) });
      return;
    }

    if (req.method === "DELETE" && path.startsWith("/api/schedules/")) {
      const id = Number(path.split("/")[3]);
      send(res, 200, await deleteSchedule(id));
      return;
    }

    if (req.method === "POST" && path === "/api/schedules/run-due") {
      send(res, 200, await runDueSchedules());
      return;
    }

    if (
      req.method === "POST" &&
      /^\/api\/schedules\/\d+\/run$/.test(path)
    ) {
      const id = Number(path.split("/")[3]);
      send(res, 200, await runSchedule(id));
      return;
    }

    if (req.method === "GET" && path === "/api/settings/tracking") {
      await ensureDataLayout();
      send(res, 200, { tracking: getTrackingDefaults() });
      return;
    }

    if (req.method === "PUT" && path === "/api/settings/tracking") {
      await ensureDataLayout();
      const body = await readJson(req);
      send(res, 200, { tracking: setTrackingDefaults(body) });
      return;
    }

    if (req.method === "GET" && path === "/api/companies") {
      await ensureDataLayout();
      send(res, 200, {
        companies: listCompanies({
          q: url.searchParams.get("q") || "",
          trackedOnly: url.searchParams.get("tracked") === "1",
        }),
      });
      return;
    }

    if (req.method === "POST" && path === "/api/companies/import-compass") {
      send(res, 200, await importCompassCompanies());
      return;
    }

    if (req.method === "POST" && path === "/api/companies") {
      await ensureDataLayout();
      const body = await readJson(req);
      send(res, 200, { company: upsertCompany(body) });
      return;
    }

    if (req.method === "GET" && path.startsWith("/api/companies/")) {
      await ensureDataLayout();
      const slug = decodeURIComponent(path.slice("/api/companies/".length));
      send(res, 200, { company: getCompany(slug) });
      return;
    }

    if (req.method === "POST" && path.startsWith("/api/companies/") && path.endsWith("/blacklist")) {
      await ensureDataLayout();
      const slug = decodeURIComponent(
        path.slice("/api/companies/".length, -"/blacklist".length),
      );
      const body = await readJson(req);
      send(res, 200, {
        company: setCompanyBlacklist(slug, body.blacklisted !== false),
      });
      return;
    }

    if (req.method === "POST" && path === "/api/capture") {
      const body = await readJson(req);
      send(res, 200, await captureJob(body));
      return;
    }

    if (req.method === "POST" && path === "/api/linkedin-import") {
      const body = await readJson(req);
      send(res, 200, await importLinkedInAlert(body));
      return;
    }

    if (req.method === "POST" && path === "/api/liveness") {
      send(res, 200, await runLivenessCheck());
      return;
    }

    if (req.method === "POST" && path === "/api/reposts") {
      send(res, 200, await detectReposts());
      return;
    }

    if (req.method === "GET" && path === "/api/ai/settings") {
      await ensureDataLayout();
      const s = getEvaluateSettings();
      send(res, 200, {
        ...s,
        apiKey: s.apiKey ? "••••••••" : "",
        hasKey: Boolean(s.apiKey),
      });
      return;
    }

    if (req.method === "PUT" && path === "/api/ai/settings") {
      await ensureDataLayout();
      const body = await readJson(req);
      send(res, 200, setEvaluateSettings(body));
      return;
    }

    if (req.method === "GET" && path.startsWith("/api/evaluations/")) {
      const id = Number(path.split("/")[3]);
      send(res, 200, { evaluation: getEvaluation(id) });
      return;
    }

    if (req.method === "POST" && path === "/api/evaluate") {
      const body = await readJson(req);
      const writeEvent = sse(res);
      writeEvent("status", { phase: "starting" });
      try {
        const evaluation = await evaluateJob({
          jobId: body.jobId,
          jdText: body.jdText,
          provider: body.provider,
          onLine: (stream, line) => writeEvent("log", { stream, line }),
        });
        writeEvent("done", { evaluation });
      } catch (err) {
        writeEvent("error", { message: err?.message || String(err) });
      }
      res.end();
      return;
    }

    notFound(res);
  } catch (err) {
    send(res, err?.status === 400 ? 400 : 500, {
      error: err?.message || String(err),
    });
  }
});

await ensureDataLayout();

server.on("error", async (err) => {
  if (err?.code !== "EADDRINUSE") {
    console.error(err);
    process.exit(1);
  }
  try {
    const res = await fetch(`http://${HOST}:${PORT}/api/health`);
    if (!res.ok) throw new Error(`health ${res.status}`);
    const body = await res.json();
    console.log(`Project X bridge already running on http://${HOST}:${PORT}`);
    console.log(`  code: ${body.codeRoot || codeRoot()}`);
    console.log(`  data: ${body.dataRoot || dataRoot()}`);
    console.log("  (reusing it; this process stays idle until you stop npm)");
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

  // In-process due-schedule poller (complements OS worker). Runs once right
  // away: slots missed while the app was offline are skipped (not run) and each
  // schedule resumes at its next future slot.
  // Started only after a successful listen so a duplicate bridge process
  // (EADDRINUSE) never double-runs schedules.
  startSchedulePoller({
    onResult: (r) =>
      console.log(
        `[schedules] ran ${r.ran}, skipped ${r.results.filter((x) => x.missed).length} missed`,
      ),
    onError: (e) => console.error("[schedules] due pass failed:", e?.message || e),
  });
});
