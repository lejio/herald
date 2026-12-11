import type { ScanRun } from "@/api";

export function scanRunKey(run: ScanRun): string {
  if (run.live || run.status === "running" || run.id === "active") {
    return "active";
  }
  if (run.id != null) return String(run.id);
  return String(run.timestamp || run.raw || Math.random());
}

export function isLiveScanRun(run: ScanRun): boolean {
  return Boolean(run.live || run.status === "running" || run.id === "active");
}

export function formatScanWhen(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function formatNum(value: unknown): string {
  const n = num(value);
  return n == null ? "—" : n.toLocaleString();
}

export function scanAdded(run: ScanRun): unknown {
  return run.new_added ?? run.added;
}

export function scanLabel(run: ScanRun): string {
  const when = formatScanWhen(run.timestamp);
  const status = run.status || "unknown";
  return `${when} · ${status}`;
}
