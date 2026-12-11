export type ScanSub = "history" | "schedule";
export type JobStatus =
  | "inbox"
  | "applied"
  | "interview"
  | "rejected"
  | "accepted"
  | "skip";

export type AppRoute =
  | { section: "scan"; sub: ScanSub }
  | { section: "scan"; sub: "run"; runId: string }
  | { section: "jobs"; status: JobStatus }
  | { section: "companies"; slug?: string }
  | { section: "portals" }
  | { section: "filters" }
  | { section: "activity" }
  | { section: "profile" }
  | { section: "settings" };

export const JOB_STATUSES: JobStatus[] = [
  "inbox",
  "applied",
  "interview",
  "rejected",
  "accepted",
  "skip",
];

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  inbox: "Inbox",
  applied: "Applied",
  interview: "Interview",
  rejected: "Rejected",
  accepted: "Accepted",
  skip: "Skip",
};

const SCAN_SUBS: ScanSub[] = ["history", "schedule"];

function normalizeScanSub(raw: string | undefined): ScanSub {
  const value = (raw || "history").toLowerCase();
  if (value === "find" || value === "capture") return "history";
  return SCAN_SUBS.includes(value as ScanSub) ? (value as ScanSub) : "history";
}

export function parseHash(hash = window.location.hash): AppRoute {
  const raw = hash.replace(/^#\/?/, "").trim();
  const parts = raw.split("/").filter(Boolean);
  const section = (parts[0] || "scan").toLowerCase();

  if (section === "scan" || section === "explore") {
    const second = (parts[1] || "history").toLowerCase();
    if (second === "run") {
      const runId = decodeURIComponent(parts[2] || "active");
      return { section: "scan", sub: "run", runId: runId || "active" };
    }
    return {
      section: "scan",
      sub: normalizeScanSub(second),
    };
  }
  if (section === "jobs") {
    const status = (parts[1] || "inbox").toLowerCase() as JobStatus;
    return {
      section: "jobs",
      status: JOB_STATUSES.includes(status) ? status : "inbox",
    };
  }
  if (section === "companies") {
    return { section: "companies", slug: parts[1] || undefined };
  }
  if (section === "portals") return { section: "portals" };
  if (section === "filters") return { section: "filters" };
  if (section === "activity") return { section: "activity" };
  if (section === "profile") return { section: "profile" };
  if (section === "settings") return { section: "settings" };
  return { section: "scan", sub: "history" };
}

export function routeToHash(route: AppRoute): string {
  switch (route.section) {
    case "scan":
      if (route.sub === "run") {
        return `#/scan/run/${encodeURIComponent(route.runId)}`;
      }
      return route.sub === "history" ? "#/scan" : `#/scan/${route.sub}`;
    case "jobs":
      return `#/jobs/${route.status}`;
    case "companies":
      return route.slug ? `#/companies/${route.slug}` : "#/companies";
    default:
      return `#/${route.section}`;
  }
}

export function navigate(route: AppRoute) {
  const next = routeToHash(route);
  if (window.location.hash !== next) {
    window.location.hash = next;
  }
}
