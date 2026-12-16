import { useCallback, useEffect, useState } from "react";
import { BrainCircuit, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { api, type AiMemory, type MemoryKind } from "@/api";
import { Section, selectClass } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDataChanged } from "@/lib/data-events";

const KINDS: { id: MemoryKind; label: string }[] = [
  { id: "fact", label: "Fact" },
  { id: "link", label: "Link" },
  { id: "preference", label: "Preference" },
  { id: "answer", label: "Answer" },
  { id: "note", label: "Note" },
];

type Draft = { id: number | null; kind: MemoryKind; key: string; value: string };
const blank: Draft = { id: null, kind: "fact", key: "", value: "" };

/** What the assistant has learned about you. Everything here can be edited or removed. */
export function MemorySection() {
  const [items, setItems] = useState<AiMemory[] | null>(null);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = useCallback(async (query: string) => {
    try {
      const res = await api.memories(query);
      setItems(res.memories);
      setError(null);
    } catch (e) {
      setItems((prev) => prev ?? []);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useDataChanged("memory", () => void load(q));

  useEffect(() => {
    const t = window.setTimeout(() => void load(q), q ? 200 : 0);
    return () => window.clearTimeout(t);
  }, [q, load]);

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      if (draft.id == null) {
        await api.saveMemory({ kind: draft.kind, key: draft.key, value: draft.value, source: "user" });
      } else {
        await api.updateMemory(draft.id, { kind: draft.kind, key: draft.key, value: draft.value });
      }
      setDraft(null);
      await load(q);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(m: AiMemory) {
    try {
      await api.deleteMemory(m.id);
      setItems((list) => (list ?? []).filter((x) => x.id !== m.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function clearAll() {
    try {
      await api.clearMemories();
      setItems([]);
      setConfirmClear(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Section
      id="profile-memory"
      title="Assistant memory"
      description="Extra context for the assistant, saved on this device after you confirm. Edit contact details and reusable answers in Details, career facts in Master CV, and scan rules in Job preferences."
      icon={<BrainCircuit className="size-[18px]" />}
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => setDraft({ ...blank })}>
          <Plus /> Add
        </Button>
      }
    >
      <div className="space-y-3">
        <Input
          aria-label="Search memory"
          placeholder="Search memory…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        {draft ? (
          <div className="space-y-2 rounded-2xl border border-primary/30 bg-primary/5 p-4" data-testid="memory-editor">
            <select
              aria-label="Memory type"
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value as MemoryKind })}
              className={selectClass}
            >
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
            <Input
              aria-label="Title"
              placeholder="Title, e.g. Portfolio site"
              value={draft.key}
              onChange={(e) => setDraft({ ...draft, key: e.target.value })}
            />
            <Textarea
              aria-label="Content"
              rows={3}
              placeholder="What should the assistant remember?"
              value={draft.value}
              onChange={(e) => setDraft({ ...draft, value: e.target.value })}
            />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void save()} disabled={busy || !draft.key.trim() || !draft.value.trim()}>
                <Check /> Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                <X /> Cancel
              </Button>
            </div>
          </div>
        ) : null}

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {items === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : items.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
            {q ? "No matches." : "Nothing yet. As you chat, the assistant will suggest things to remember and you decide what to keep."}
          </p>
        ) : (
          <ul className="space-y-2">
            {items.map((m) => (
              <li key={m.id} className="flex items-start gap-3 rounded-2xl border border-border bg-muted/30 p-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{m.key}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-normal uppercase tracking-wide text-muted-foreground">
                      {m.kind}
                    </span>
                  </p>
                  <p className="mt-0.5 break-words text-sm text-muted-foreground">{m.value}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${m.key}`}
                  onClick={() => setDraft({ id: m.id, kind: m.kind, key: m.key, value: m.value })}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${m.key}`}
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => void remove(m)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}

        {items && items.length > 0 ? (
          <div className="flex items-center gap-2 pt-1">
            {confirmClear ? (
              <>
                <span className="text-sm text-muted-foreground">Remove all {items.length} memories?</span>
                <Button size="sm" variant="destructive" onClick={() => void clearAll()}>
                  Yes, clear
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setConfirmClear(true)}>
                Clear memory
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </Section>
  );
}
