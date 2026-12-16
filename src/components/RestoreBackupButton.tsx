import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { api, type BackupRestore } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { readBackupPreferences } from "@/lib/backup-preferences";

export function RestoreBackupButton({
  disabled,
  onBusyChange,
  onRestored,
}: {
  disabled?: boolean;
  onBusyChange: (busy: boolean) => void;
  onRestored: (result: BackupRestore) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function restore() {
    if (!file || restoring) return;
    onBusyChange(true);
    setRestoring(true);
    setError(null);
    try {
      const result = await api.importData(file, readBackupPreferences());
      setFile(null);
      onRestored(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoring(false);
      onBusyChange(false);
    }
  }

  return (
    <>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".heraldbackup"
        aria-label="Herald backup file"
        onChange={(event) => {
          setFile(event.currentTarget.files?.[0] ?? null);
          setError(null);
          event.currentTarget.value = "";
        }}
      />
      <Button variant="outline" disabled={disabled} onClick={() => picker.current?.click()}>
        <Upload /> Restore from backup
      </Button>
      <Dialog open={file != null} onOpenChange={(open) => { if (!open && !restoring) setFile(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Restore Herald backup?</DialogTitle>
            <DialogDescription>
              Restoring replaces the job-search data and settings on this computer. Herald saves a
              recovery backup in its exports folder before replacing anything.
            </DialogDescription>
          </DialogHeader>
          <p className="break-all text-sm font-medium">{file?.name}</p>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <DialogFooter>
            <Button variant="ghost" disabled={restoring} onClick={() => setFile(null)}>Cancel</Button>
            <Button disabled={restoring} onClick={() => void restore()}>
              {restoring ? <><Loader2 className="animate-spin" /> Restoring…</> : "Restore backup"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
