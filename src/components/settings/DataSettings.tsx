import { useState } from "react";
import { Download, FolderOpen, RotateCcw, Trash2 } from "lucide-react";
import { api, type BackupRestore, type ResetScope } from "@/api";
import { RestoreBackupButton } from "@/components/RestoreBackupButton";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { revealPath } from "@/lib/native";
import { readBackupPreferences } from "@/lib/backup-preferences";
import { isTauriApp } from "@/lib/native-apply";
import { toast } from "sonner";

type Action = {
  scope: ResetScope;
  title: string;
  description: string;
  confirmText?: string;
};

const ACTIONS: Action[] = [
  {
    scope: "preferences",
    title: "Reset job preferences",
    description: "Clears title, location, salary and freshness filters. Sources and jobs are kept.",
  },
  {
    scope: "jobs",
    title: "Clear all jobs",
    description: "Removes every job from your pipeline, including applied and skipped history.",
  },
  {
    scope: "profile",
    title: "Reset profile and CVs",
    description: "Removes your profile answers and all CV files, then re-opens setup.",
  },
  {
    scope: "everything",
    title: "Reset everything",
    description:
      "Deletes your profile, CVs, jobs, sources, scans, saved logins and settings, and starts fresh. This can't be undone.",
    confirmText: "RESET",
  },
];

export function DataSettings({
  onRedoSetup,
  onReset,
  onRestored,
}: {
  onRedoSetup: () => void;
  onReset: () => void;
  onRestored: (result: BackupRestore) => void;
}) {
  const [pending, setPending] = useState<Action | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<string | null>(null);

  async function exportAll() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.exportData(readBackupPreferences());
      setExported(res.path);
      toast.success("Backup saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function redo() {
    setBusy(true);
    setError(null);
    try {
      await api.resetOnboarding();
      onRedoSetup();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function runReset(action: Action) {
    setBusy(true);
    setError(null);
    try {
      await api.resetData(action.scope);
      setPending(null);
      setTyped("");
      if (action.scope === "profile" || action.scope === "everything") {
        onReset();
      } else {
        toast.success(`${action.title}: done`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className="text-sm font-semibold">Backup and restore</h3>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Create a portable backup</p>
            <p className="text-sm text-muted-foreground">
              Save your profile, jobs, statuses, blacklist, CVs, preferences and history in one file.
              Keep it private. API keys and browser sign-ins stay on this computer.
            </p>
            {exported ? <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{exported}</p> : null}
          </div>
          <Button variant="outline" onClick={() => void exportAll()} disabled={busy}>
            <Download /> Export backup
          </Button>
          {exported && isTauriApp() ? (
            <Button variant="ghost" onClick={() => void revealPath(exported)}>
              <FolderOpen /> Show in Finder
            </Button>
          ) : null}
        </div>
        <RestoreBackupButton disabled={busy} onBusyChange={setBusy} onRestored={onRestored} />
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold">Setup</h3>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Redo setup</p>
            <p className="text-sm text-muted-foreground">
              Walk through the welcome flow again. Your profile and data are kept.
            </p>
          </div>
          <Button variant="outline" onClick={() => void redo()} disabled={busy}>
            <RotateCcw /> Redo setup
          </Button>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-destructive">Danger zone</h3>
        <ul className="divide-y divide-border rounded-2xl border border-destructive/30 bg-card">
          {ACTIONS.map((a) => (
            <li key={a.scope} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{a.title}</p>
                <p className="text-sm text-muted-foreground">{a.description}</p>
              </div>
              <Button variant="destructive" size="sm" disabled={busy} onClick={() => setPending(a)}>
                <Trash2 /> {a.scope === "everything" ? "Reset…" : "Clear…"}
              </Button>
            </li>
          ))}
        </ul>
      </section>

      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}

      <Dialog
        open={pending != null}
        onOpenChange={(o) => {
          if (!o) {
            setPending(null);
            setTyped("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{pending?.title}?</DialogTitle>
            <DialogDescription>{pending?.description}</DialogDescription>
          </DialogHeader>
          {pending?.confirmText ? (
            <div className="space-y-1.5">
              <p className="text-sm">
                Type <strong className="font-mono">{pending.confirmText}</strong> to confirm.
              </p>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Confirmation" autoFocus />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={busy || (pending?.confirmText != null && typed !== pending.confirmText)}
              onClick={() => pending && void runReset(pending)}
            >
              {pending?.scope === "everything" ? "Reset everything" : "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
