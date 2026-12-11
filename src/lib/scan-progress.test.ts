import { describe, expect, it } from "vitest";
import {
  parseAtsFullProgress,
  parseDayforceProgress,
  parseHnProgress,
  parsePortalsProgress,
  parseScanProgress,
} from "./scan-progress";

function logs(...lines: string[]) {
  return lines.map((line) => ({ stream: "stderr", line }));
}

const SAMPLE = logs(
  "Reverse ATS scan — ats: greenhouse, lever, ashby, workday, icims, bamboohr, paylocity, join, workable | since 7d | limit 500/ats | shuffled",
  "⚙  greenhouse — 500 companies",
  '{"kind":"offer","company":"addepar1","title":"Sr. Software Engineer","url":"https://example.com/1","location":"Remote","postedAt":"2026-12-01","source":"greenhouse-full"}',
  '{"kind":"offer","company":"a16z","title":"Partner 16","url":"https://example.com/2","location":"SF","postedAt":"2026-12-02","source":"greenhouse-full"}',
  '{"kind":"offer","company":"alarmcom","title":"DevOps Engineer","url":"https://example.com/3","location":"VA","postedAt":"2026-12-02","source":"greenhouse-full"}',
  "  200/500 scanned, 3 total matches",
  '{"kind":"offer","company":"allen","title":"Software Developer II","url":"https://example.com/4","location":"MD","postedAt":"2026-12-07","source":"greenhouse-full"}',
  '{"kind":"offer","company":"allen","title":"Software Developer III","url":"https://example.com/5","location":"MD","postedAt":"2026-12-07","source":"greenhouse-full"}',
  '{"kind":"offer","company":"dhi","title":"Associate Software Engineer","url":"https://example.com/6","location":"Denver","postedAt":"2026-12-07","source":"greenhouse-full"}',
  '{"kind":"offer","company":"spark","title":"Junior Software Engineer","url":"https://example.com/7","location":"MD","postedAt":"2026-12-01","source":"greenhouse-full"}',
  '{"kind":"offer","company":"toggle","title":"Backend Engineer","url":"https://example.com/8","location":"NY","postedAt":"2026-12-07","source":"greenhouse-full"}',
  '{"kind":"offer","company":"toggle","title":"Backend Software Engineer","url":"https://example.com/9","location":"NY","postedAt":"2026-12-07","source":"greenhouse-full"}',
  '{"kind":"offer","company":"toggle","title":"Fullstack Engineer","url":"https://example.com/10","location":"NY","postedAt":"2026-12-07","source":"greenhouse-full"}',
  '{"kind":"offer","company":"toggle","title":"Sr. Backend Engineer","url":"https://example.com/11","location":"NY","postedAt":"2026-12-07","source":"greenhouse-full"}',
  "  400/500 scanned, 11 total matches",
  "  500/500 scanned, 11 total matches",
  "  done (208 unreachable boards, 0 retired boards skipped)",
  "⚙  lever — 500 companies",
  '{"kind":"offer","company":"pattern","title":"Software Engineer","url":"https://example.com/12","location":"UT","postedAt":"2026-12-02","source":"lever-full"}',
  '{"kind":"offer","company":"woven","title":"Embedded Software Engineer","url":"https://example.com/13","location":"MI","postedAt":"2026-12-02","source":"lever-full"}',
  "  200/500 scanned, 13 total matches",
  "  400/500 scanned, 13 total matches",
  '{"kind":"offer","company":"redhorse","title":"Front-End Developer","url":"https://example.com/14","location":"VA","postedAt":"2026-12-02","source":"lever-full"}',
  "  500/500 scanned, 14 total matches",
  "  done (284 unreachable boards, 1 retired boards skipped)",
  "⚙  ashby — 500 companies",
  '{"kind":"offer","company":"coderabbit","title":"Forward Deployed Engineer","url":"https://example.com/15","location":"SF","postedAt":"2026-12-01","source":"ashby-full"}',
  "  200/500 scanned, 15 total matches",
  '{"kind":"offer","company":"quanta","title":"Software Engineer","url":"https://example.com/16","location":"SF","postedAt":"2026-12-02","source":"ashby-full"}',
  '{"kind":"offer","company":"substack","title":"Full Stack Software Engineer","url":"https://example.com/17","location":"NY","postedAt":"2026-12-02","source":"ashby-full"}',
  '{"kind":"offer","company":"oneapp","title":"Software Engineer","url":"https://example.com/18","location":"Remote","postedAt":"2026-12-08","source":"ashby-full"}',
  '{"kind":"offer","company":"lavendo","title":"Forward Deployed Engineer","url":"https://example.com/19","location":"SJ","postedAt":"2026-12-07","source":"ashby-full"}',
  "  400/500 scanned, 19 total matches",
  '{"kind":"offer","company":"gem","title":"Sr. Cloud Platform Engineer","url":"https://example.com/20","location":"NM","postedAt":"2026-12-04","source":"ashby-full"}',
  "  500/500 scanned, 20 total matches",
  "  done (132 unreachable boards, 0 retired boards skipped)",
  "⚙  workday — 303 companies",
  "⚠️  workday: rakuten.wd1.myworkdayjobs.com answered 429, Retry-After absent, body[0..200]: <!DOCTYPE html>",
  "⚠️  workday: tempus.wd5.myworkdayjobs.com answered 429, Retry-After absent, body[0..200]: <!DOCTYPE html>",
  "⚠️  workday: coaction.wd1.myworkdayjobs.com answered 429, Retry-After absent, body[0..200]: <!DOCTYPE html>",
  "⚠️  workday: circuit breaker open: HTTP 429 from 3 different tenant hosts in a row (rakuten.wd1.myworkdayjobs.com, tempus.wd5.myworkdayjobs.com, coaction.wd1.myworkdayjobs.com); no further Workday requests this run",
  "  200/303 scanned, 20 total matches",
  "⚠️  workday: elkay.wd1.myworkdayjobs.com answered 429, Retry-After absent, body[0..200]: <!DOCTYPE html>",
  "  303/303 scanned, 20 total matches",
  "  done (303 unreachable boards, 0 retired boards skipped)",
  "⚙  icims — 500 companies",
  '{"kind":"offer","company":"indeed","title":"Site Reliability Engineer II","url":"https://example.com/21","location":"Remote","postedAt":"2026-12-03","source":"icims-full"}',
);

describe("parseAtsFullProgress", () => {
  it("returns undetected empty state for unrelated logs", () => {
    const result = parseAtsFullProgress(
      logs("portals scan starting", "nothing useful"),
    );
    expect(result.detected).toBe(false);
    expect(result.sources).toEqual([]);
    expect(result.events).toEqual([]);
  });

  it("seeds queued sources from the header", () => {
    const result = parseAtsFullProgress(
      logs(
        "Reverse ATS scan — ats: greenhouse, lever, ashby | since 7d | limit 500/ats | shuffled",
      ),
    );
    expect(result.detected).toBe(true);
    expect(result.sinceDays).toBe(7);
    expect(result.limit).toBe(500);
    expect(result.shuffled).toBe(true);
    expect(result.sources.map((s) => s.ats)).toEqual([
      "greenhouse",
      "lever",
      "ashby",
    ]);
    expect(result.sources.every((s) => s.status === "queued")).toBe(true);
    expect(result.events[0]?.kind).toBe("run_start");
  });

  it("tracks greenhouse → lever → ashby progress and match deltas", () => {
    const result = parseAtsFullProgress(SAMPLE);
    const gh = result.sources.find((s) => s.ats === "greenhouse")!;
    const lever = result.sources.find((s) => s.ats === "lever")!;
    const ashby = result.sources.find((s) => s.ats === "ashby")!;

    expect(gh.status).toBe("noisy");
    expect(gh.companies).toBe(500);
    expect(gh.scanned).toBe(500);
    expect(gh.matches).toBe(11);
    expect(gh.unreachable).toBe(208);
    expect(gh.retired).toBe(0);

    expect(lever.status).toBe("noisy");
    expect(lever.matches).toBe(3);
    expect(lever.unreachable).toBe(284);
    expect(lever.retired).toBe(1);

    expect(ashby.status).toBe("noisy");
    expect(ashby.matches).toBe(6);
    expect(ashby.unreachable).toBe(132);

    expect(result.matches).toBeGreaterThanOrEqual(21);
    expect(result.activeAts).toBe("icims");
  });

  it("marks workday aborted after circuit breaker and keeps unreachable from done", () => {
    const result = parseAtsFullProgress(SAMPLE);
    const wd = result.sources.find((s) => s.ats === "workday")!;
    expect(wd.status).toBe("aborted");
    expect(wd.matches).toBe(0);
    expect(wd.unreachable).toBe(303);
    expect(wd.warnings.some((w) => /circuit breaker/i.test(w))).toBe(true);
    expect(result.events.some((e) => e.kind === "breaker")).toBe(true);
  });

  it("emits ats_start / ats_done timeline events without offer spam", () => {
    const result = parseAtsFullProgress(SAMPLE);
    expect(result.events.every((e) => e.kind !== "warning" || e.ats)).toBe(true);
    expect(result.events.filter((e) => e.kind === "ats_start").length).toBeGreaterThanOrEqual(5);
    expect(result.events.filter((e) => e.kind === "ats_done").length).toBeGreaterThanOrEqual(4);
    expect(result.events.some((e) => /addepar|offer/i.test(e.label))).toBe(false);
  });

  it("handles resume skip lines", () => {
    const result = parseAtsFullProgress(
      logs(
        "Reverse ATS scan — ats: greenhouse, lever | since 3d",
        "⚙  greenhouse — already complete in resumed checkpoint, skipping",
        "⚙  lever — 100 companies",
      ),
    );
    expect(result.sources.find((s) => s.ats === "greenhouse")?.status).toBe(
      "skipped",
    );
    expect(result.sources.find((s) => s.ats === "lever")?.status).toBe("active");
    expect(result.activeAts).toBe("lever");
  });

  it("parses VC seed scans into timeline + source checklist", () => {
    const result = parseAtsFullProgress(
      logs(
        "Reverse ATS scan — seeds: yc, a16z | since 7d | limit 500/ats | shuffled | DRY RUN",
        "🌱 Y Combinator Portfolio (yc-seed) — fetching portfolio...",
        "  done — 500 companies probed, 0 matches (0 errors, 464 with no board found)",
        "🌱 Andreessen Horowitz (a16z) Portfolio (a16z-seed) — fetching portfolio...",
        '{"kind":"offer","company":"SentiLink","title":"Founding Mobile Software Engineer","url":"https://jobs.ashbyhq.com/sentilink/1","location":"United States · Remote","postedAt":"2026-12-01","source":"a16z-seed"}',
        '{"kind":"offer","company":"Tennr","title":"Backend Software Engineer","url":"https://jobs.ashbyhq.com/tennr/2","location":"New York","postedAt":"2026-12-07","source":"a16z-seed"}',
        "  done — 500 companies probed, 2 matches (0 errors, 301 with no board found)",
        "::career-ops:scan-summary::",
        "[project-x] Verifying liveness of 2 match(es) with Obscura CDP (anonymous/stealth)...",
        "[project-x] Obscura liveness: 2/2 passed (0 expired)",
      ),
    );

    expect(result.detected).toBe(true);
    expect(result.kind).toBe("ats-full");
    expect(result.sinceDays).toBe(7);
    expect(result.limit).toBe(500);
    expect(result.shuffled).toBe(true);
    expect(result.sources.map((s) => s.ats)).toEqual(["yc-seed", "a16z-seed"]);

    const yc = result.sources.find((s) => s.ats === "yc-seed")!;
    const a16z = result.sources.find((s) => s.ats === "a16z-seed")!;
    expect(yc.status).toBe("done");
    expect(yc.companies).toBe(500);
    expect(yc.scanned).toBe(500);
    expect(yc.matches).toBe(0);
    expect(yc.unreachable).toBe(464);

    expect(a16z.status).toBe("done");
    expect(a16z.companies).toBe(500);
    expect(a16z.matches).toBe(2);
    expect(a16z.unreachable).toBe(301);

    expect(result.matches).toBe(2);
    expect(result.companiesScanned).toBe(1000);
    expect(result.complete).toBe(true);
    expect(result.activeAts).toBeNull();

    expect(result.events[0]).toMatchObject({
      kind: "run_start",
      detail: expect.stringContaining("dry run"),
    });
    expect(result.events.some((e) => e.kind === "ats_start" && e.ats === "yc-seed")).toBe(
      true,
    );
    expect(result.events.some((e) => e.kind === "ats_done" && e.ats === "a16z-seed")).toBe(
      true,
    );
    expect(result.events.some((e) => e.kind === "complete")).toBe(true);
    expect(result.events.some((e) => /Obscura liveness/i.test(e.label))).toBe(true);
  });

  it("parses combined ats + seeds + history header segments", () => {
    const result = parseAtsFullProgress(
      logs(
        "Reverse ATS scan — ats: greenhouse | seeds: yc | history seeds | since 3d",
        "⚙  greenhouse — 10 companies",
        "  done (0 unreachable boards, 0 retired boards skipped)",
        "🌱 Application history — 4 unique ATS board(s) derived locally...",
        "  done — 4 board(s) probed, 1 without a scanner provider (0 errors)",
        "🌱 Y Combinator Portfolio (yc-seed) — fetching portfolio...",
        "  done — 10 companies probed, 0 matches (0 errors, 8 with no board found)",
      ),
    );
    expect(result.sources.map((s) => s.ats)).toEqual([
      "greenhouse",
      "yc-seed",
      "history-seeds",
    ]);
    expect(result.sources.find((s) => s.ats === "history-seeds")?.status).toBe("done");
    expect(result.sources.find((s) => s.ats === "history-seeds")?.companies).toBe(4);
    expect(result.complete).toBe(true);
  });
});

describe("parsePortalsProgress", () => {
  it("builds timeline from header + heartbeats + summary", () => {
    const result = parsePortalsProgress(
      logs(
        "Scanning 180 companies; 20 job boards; 2 local parser; 0 skipped — no provider matched via providers",
        "(dry run — no files will be written)",
        "[12:01:01] scan: 25/200 sources done",
        "[12:01:20] scan: 50/200 sources done",
        "scan: retrying 2 board(s) that failed on a transient error, one at a time: Acme, Beta",
        "[12:02:00] scan: 200/200 sources done",
        "::career-ops:scan-summary::",
        "Portal Scan — 2026-12-07",
        "Total jobs found:      40",
        "New offers added:      12",
      ),
    );
    expect(result.detected).toBe(true);
    expect(result.kind).toBe("portals");
    expect(result.companiesScanned).toBe(200);
    expect(result.matches).toBe(12);
    expect(result.complete).toBe(true);
    expect(result.events[0]?.kind).toBe("run_start");
    expect(result.events.some((e) => e.kind === "progress")).toBe(true);
    expect(result.events.some((e) => e.kind === "warning")).toBe(true);
    expect(result.events.some((e) => e.kind === "complete")).toBe(true);
    expect(result.sources[0]?.companies).toBe(200);
  });
});

describe("parseHnProgress", () => {
  it("tracks fetch, mode, matches, and summary", () => {
    const result = parseHnProgress(
      logs(
        "🔍 Fetching latest HN Hiring data...",
        "✨ AI Key detected. Processing with Gemini...",
        "  ✅ AI Match: Acme",
        "  ✅ AI Match: Beta",
        "::career-ops:scan-summary::",
        "HN Scan — 2026-12-07",
        "Postings fetched:   80",
        "New offers:         2",
      ),
    );
    expect(result.detected).toBe(true);
    expect(result.kind).toBe("hn");
    expect(result.matches).toBe(2);
    expect(result.companiesScanned).toBe(80);
    expect(result.complete).toBe(true);
    expect(result.events.some((e) => /AI extraction/i.test(e.label))).toBe(true);
  });
});

describe("parseDayforceProgress", () => {
  it("tracks per-board scanning lines", () => {
    const result = parseDayforceProgress(
      logs(
        "  Scanning acme/careers... 12 found, 3 passed filters",
        "  Scanning beta/jobs... ERROR",
        "  Scanning gamma/board... SKIPPED (interactive challenge)",
        "::career-ops:scan-summary::",
        "Dayforce Scan — 2026-12-07",
        "Boards scanned:     3",
        "New offers:         3",
      ),
    );
    expect(result.detected).toBe(true);
    expect(result.kind).toBe("dayforce");
    expect(result.sources.map((s) => s.ats)).toEqual([
      "acme/careers",
      "beta/jobs",
      "gamma/board",
    ]);
    expect(result.sources.find((s) => s.ats === "acme/careers")?.status).toBe("done");
    expect(result.sources.find((s) => s.ats === "beta/jobs")?.status).toBe("noisy");
    expect(result.sources.find((s) => s.ats === "gamma/board")?.status).toBe("skipped");
    expect(result.matches).toBe(3);
    expect(result.complete).toBe(true);
  });
});

describe("parseScanProgress", () => {
  it("routes by scanType and auto-detects from logs", () => {
    const seeds = parseScanProgress(
      logs(
        "Reverse ATS scan — seeds: yc | since 7d",
        "🌱 Y Combinator Portfolio (yc-seed) — fetching portfolio...",
      ),
      "ats-full",
    );
    expect(seeds.kind).toBe("ats-full");
    expect(seeds.detected).toBe(true);

    const portals = parseScanProgress(
      logs("[12:00:00] scan: 25/100 sources done"),
      "portals",
    );
    expect(portals.kind).toBe("portals");
    expect(portals.detected).toBe(true);

    const auto = parseScanProgress(
      logs("🔍 Fetching latest HN Hiring data..."),
    );
    expect(auto.kind).toBe("hn");
  });
});
