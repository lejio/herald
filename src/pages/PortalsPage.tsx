import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ExternalLink,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { api, PortalEntry, PortalsResponse } from "../api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type Kind = "tracked_companies" | "job_boards";

type SortKey = "name" | "domain" | "provider" | "channel" | "status";

type SortState = {
  key: SortKey;
  dir: "asc" | "desc";
};

type FormState = {
  kind: Kind;
  name: string;
  careers_url: string;
  provider: string;
  api: string;
  channel: string;
  notes: string;
  enabled: boolean;
  editIndex: number | null;
};

const emptyForm = (): FormState => ({
  kind: "tracked_companies",
  name: "",
  careers_url: "",
  provider: "",
  api: "",
  channel: "",
  notes: "",
  enabled: true,
  editIndex: null,
});

const defaultSort: SortState = { key: "name", dir: "asc" };

function hostnameOf(url?: string) {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function compareText(a: string, b: string) {
  return a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
}

function sortValue(row: PortalEntry, key: SortKey): string | number {
  switch (key) {
    case "name":
      return row.name || "";
    case "domain":
      return (
        hostnameOf(String(row.careers_url || "")) ||
        String(row.channel || "") ||
        ""
      );
    case "provider":
      return String(row.provider || "auto");
    case "channel":
      return String(row.channel || row.notes || "");
    case "status":
      return row.enabled === false ? 1 : 0;
    default:
      return "";
  }
}

function SortIcon({ active, dir }: { active: boolean; dir: "asc" | "desc" }) {
  if (!active) {
    return <ArrowUpDown className="size-3 opacity-40" />;
  }
  return dir === "asc" ? (
    <ArrowUp className="size-3" />
  ) : (
    <ArrowDown className="size-3" />
  );
}

export function PortalsPage() {
  const [data, setData] = useState<PortalsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [query, setQuery] = useState("");
  const [enabledOnly, setEnabledOnly] = useState(false);
  const [sortByKind, setSortByKind] = useState<Record<Kind, SortState>>({
    tracked_companies: defaultSort,
    job_boards: defaultSort,
  });

  async function refresh() {
    setError(null);
    setData(await api.portals());
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);

  const filteredIndexes = useMemo(() => {
    const result: Record<Kind, number[]> = {
      tracked_companies: [],
      job_boards: [],
    };
    if (!data) return result;
    const q = query.trim().toLowerCase();
    for (const kind of ["tracked_companies", "job_boards"] as Kind[]) {
      const indexes: number[] = [];
      data[kind].forEach((row, index) => {
        if (enabledOnly && row.enabled === false) return;
        if (q) {
          const hay = [
            row.name,
            row.careers_url,
            row.provider,
            row.api,
            row.channel,
            row.notes,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return;
        }
        indexes.push(index);
      });

      const sort = sortByKind[kind];
      indexes.sort((a, b) => {
        const left = sortValue(data[kind][a], sort.key);
        const right = sortValue(data[kind][b], sort.key);
        const cmp =
          typeof left === "number" && typeof right === "number"
            ? left - right
            : compareText(String(left), String(right));
        return sort.dir === "asc" ? cmp : -cmp;
      });

      result[kind] = indexes;
    }
    return result;
  }, [data, query, enabledOnly, sortByKind]);

  function toggleSort(kind: Kind, key: SortKey) {
    setSortByKind((prev) => {
      const current = prev[kind];
      if (current.key === key) {
        return {
          ...prev,
          [kind]: { key, dir: current.dir === "asc" ? "desc" : "asc" },
        };
      }
      return { ...prev, [kind]: { key, dir: "asc" } };
    });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const entry: PortalEntry = {
        name: form.name.trim(),
        enabled: form.enabled,
      };
      if (form.careers_url.trim()) entry.careers_url = form.careers_url.trim();
      if (form.provider.trim()) entry.provider = form.provider.trim();
      if (form.api.trim()) entry.api = form.api.trim();
      if (form.kind === "job_boards") {
        if (form.channel.trim()) entry.channel = form.channel.trim();
        if (form.notes.trim()) entry.notes = form.notes.trim();
      }
      const next = await api.upsertPortal({
        kind: form.kind,
        entry,
        index: form.editIndex ?? undefined,
      });
      setData(next);
      setForm(emptyForm());
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function edit(kind: Kind, index: number, entry: PortalEntry) {
    setForm({
      kind,
      name: entry.name || "",
      careers_url: String(entry.careers_url || ""),
      provider: String(entry.provider || ""),
      api: String(entry.api || ""),
      channel: String(entry.channel || ""),
      notes: String(entry.notes || ""),
      enabled: entry.enabled !== false,
      editIndex: index,
    });
    setShowForm(true);
  }

  async function toggle(kind: Kind, index: number, enabled: boolean) {
    setBusy(true);
    try {
      setData(await api.setEnabled({ kind, index, enabled }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function bulk(kind: Kind, enabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      setData(
        await api.bulkSetEnabled({
          kind,
          enabled,
          indexes: filteredIndexes[kind],
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(kind: Kind, index: number) {
    if (!confirm("Delete this portal?")) return;
    setBusy(true);
    try {
      setData(await api.deletePortal({ kind, index }));
      if (form.editIndex === index && form.kind === kind) {
        setForm(emptyForm());
        setShowForm(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (
      !confirm(
        "Import stock seed (~205 companies + 32 boards) and overlay your career-ops-data title/location/salary filters?\n\nSQLite will be updated and a portals.yml backup written for the scanner.",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setData(await api.importPortals());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function SortHeader({
    kind,
    column,
    label,
    className,
  }: {
    kind: Kind;
    column: SortKey;
    label: string;
    className?: string;
  }) {
    const sort = sortByKind[kind];
    const active = sort.key === column;
    return (
      <th
        className={cn(
          "overflow-hidden px-2 py-2 text-left text-[11px] font-medium tracking-wide text-muted-foreground",
          className,
        )}
      >
        <button
          type="button"
          onClick={() => toggleSort(kind, column)}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-1 py-0.5 -ml-1 transition-colors hover:bg-muted hover:text-foreground",
            active && "text-foreground",
          )}
          aria-label={`Sort by ${label}`}
        >
          {label}
          <SortIcon active={active} dir={sort.dir} />
        </button>
      </th>
    );
  }

  function renderSection(kind: Kind, title: string) {
    const indexes = filteredIndexes[kind];
    const counts = data?.counts?.[kind];
    const enabled = counts?.enabled ?? 0;
    const total = counts?.total ?? 0;
    const paused = Math.max(0, total - enabled);
    const isBoards = kind === "job_boards";

    return (
      <section key={kind} className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-medium">{title}</h2>
            <p className="text-xs text-muted-foreground">
              <span className="tabular-nums text-foreground">{enabled}</span>{" "}
              enabled ·{" "}
              <span className="tabular-nums">{paused}</span> paused
              {indexes.length !== (data?.[kind].length || 0)
                ? ` · showing ${indexes.length}`
                : ""}
            </p>
          </div>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy || indexes.length === 0}
              onClick={() => bulk(kind, true)}
            >
              Enable visible
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={busy || indexes.length === 0}
              onClick={() => bulk(kind, false)}
            >
              Pause visible
            </Button>
          </div>
        </div>

        {indexes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
            No matches
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card/40">
            <table className="w-full table-fixed border-collapse text-sm">
              <colgroup>
                <col className={isBoards ? "w-[28%]" : "w-[32%]"} />
                <col className={isBoards ? "w-[22%]" : "w-[28%]"} />
                <col className="w-[14%]" />
                {isBoards ? <col className="w-[16%]" /> : null}
                <col className="w-[12%]" />
                <col className="w-[10%]" />
              </colgroup>
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <SortHeader
                    kind={kind}
                    column="name"
                    label={isBoards ? "Board" : "Company"}
                  />
                  <SortHeader kind={kind} column="domain" label="Domain" />
                  <SortHeader kind={kind} column="provider" label="Provider" />
                  {isBoards ? (
                    <SortHeader kind={kind} column="channel" label="Channel" />
                  ) : null}
                  <SortHeader kind={kind} column="status" label="Status" />
                  <th className="px-2 py-2 text-right text-[11px] font-medium tracking-wide text-muted-foreground">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {indexes.map((index) => {
                  const row = data![kind][index];
                  const enabledRow = row.enabled !== false;
                  const host = hostnameOf(String(row.careers_url || ""));
                  const careersUrl = String(row.careers_url || "");
                  return (
                    <tr
                      key={`${kind}-${index}-${row.name}`}
                      className={cn(
                        "group transition-colors hover:bg-muted/30",
                        !enabledRow && "opacity-60",
                      )}
                    >
                      <td className="overflow-hidden px-2 py-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <CompanyLogo name={row.name} size={18} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">
                              {row.name}
                            </div>
                            {row.notes && !isBoards ? (
                              <div className="truncate text-[11px] text-muted-foreground">
                                {String(row.notes)}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="overflow-hidden px-2 py-2">
                        {careersUrl ? (
                          <a
                            href={careersUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                            title={careersUrl}
                          >
                            <span className="truncate">
                              {host || careersUrl}
                            </span>
                            <ExternalLink className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
                          </a>
                        ) : row.channel ? (
                          <span className="block truncate font-mono text-[11px] text-muted-foreground">
                            channel: {String(row.channel)}
                          </span>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            —
                          </span>
                        )}
                      </td>
                      <td className="overflow-hidden px-2 py-2">
                        <Badge
                          variant="secondary"
                          className="max-w-full truncate font-normal"
                          title={String(row.provider || "auto")}
                        >
                          {String(row.provider || "auto")}
                        </Badge>
                      </td>
                      {isBoards ? (
                        <td className="overflow-hidden px-2 py-2">
                          <div className="min-w-0">
                            <div className="truncate text-xs">
                              {row.channel ? String(row.channel) : "—"}
                            </div>
                            {row.notes ? (
                              <div className="truncate text-[11px] text-muted-foreground">
                                {String(row.notes)}
                              </div>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                      <td className="overflow-hidden px-2 py-2">
                        <div className="flex items-center gap-1.5">
                          <Switch
                            size="sm"
                            checked={enabledRow}
                            disabled={busy}
                            onCheckedChange={(checked) =>
                              toggle(kind, index, checked)
                            }
                            aria-label={
                              enabledRow
                                ? `Pause ${row.name}`
                                : `Enable ${row.name}`
                            }
                          />
                          <span
                            className={cn(
                              "truncate text-[11px] font-medium",
                              enabledRow
                                ? "text-foreground"
                                : "text-muted-foreground",
                            )}
                          >
                            {enabledRow ? "On" : "Off"}
                          </span>
                        </div>
                      </td>
                      <td className="overflow-hidden px-2 py-2">
                        <div className="flex justify-end gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => edit(kind, index, row)}
                            aria-label={`Edit ${row.name}`}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            disabled={busy}
                            onClick={() => remove(kind, index)}
                            aria-label={`Delete ${row.name}`}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }

  return (
    <>
      <PageHeader
        title="Portals"
        description="Companies and boards to scan. Only enabled entries are included."
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => refresh()}
            >
              <RefreshCw />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={runImport}
            >
              Import seed
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setForm(emptyForm());
                setShowForm(true);
              }}
            >
              <Plus />
              Add
            </Button>
          </>
        }
      />
      <ErrorBanner message={error} />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, domain, provider…"
          className="max-w-xs"
        />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox
            checked={enabledOnly}
            onCheckedChange={(v) => setEnabledOnly(v === true)}
          />
          Enabled only
        </label>
      </div>

      <div className="space-y-8">
        {renderSection("tracked_companies", "Companies")}
        {renderSection("job_boards", "Job boards")}
      </div>

      <Dialog
        open={showForm}
        onOpenChange={(open) => {
          setShowForm(open);
          if (!open) setForm(emptyForm());
        }}
      >
        <DialogContent className="sm:max-w-md" showCloseButton>
          <DialogHeader>
            <DialogTitle>
              {form.editIndex == null
                ? form.kind === "tracked_companies"
                  ? "Add company"
                  : "Add board"
                : "Edit portal"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="kind">Kind</Label>
              <select
                id="kind"
                value={form.kind}
                onChange={(e) =>
                  setForm((f) => ({ ...f, kind: e.target.value as Kind }))
                }
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
              >
                <option value="tracked_companies">Tracked company</option>
                <option value="job_boards">Job board</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                required
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                placeholder={
                  form.kind === "tracked_companies" ? "Anthropic" : "Remotive"
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="url">
                Careers URL
                {form.kind === "job_boards" ? " (optional)" : ""}
              </Label>
              <Input
                id="url"
                required={form.kind === "tracked_companies"}
                value={form.careers_url}
                onChange={(e) =>
                  setForm((f) => ({ ...f, careers_url: e.target.value }))
                }
                placeholder="https://job-boards.greenhouse.io/anthropic"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="provider">Provider</Label>
                <Input
                  id="provider"
                  value={form.provider}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, provider: e.target.value }))
                  }
                  placeholder="greenhouse"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="api">API URL</Label>
                <Input
                  id="api"
                  value={form.api}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, api: e.target.value }))
                  }
                />
              </div>
            </div>
            {form.kind === "job_boards" ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="channel">Channel</Label>
                  <Input
                    id="channel"
                    value={form.channel}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, channel: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="notes">Notes</Label>
                  <Input
                    id="notes"
                    value={form.notes}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, notes: e.target.value }))
                    }
                  />
                </div>
              </div>
            ) : null}
            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={form.enabled}
                onCheckedChange={(checked) =>
                  setForm((f) => ({ ...f, enabled: checked }))
                }
              />
              Enabled
            </label>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowForm(false);
                  setForm(emptyForm());
                }}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {form.editIndex == null ? "Add" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
