import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  streamAssistantChat,
  type AssistantStreamEvent,
  type ChatMessage,
  type PendingToolCall,
  type UserProfile,
} from "@/api";
import {
  profileSectionsFor,
  runClientTool,
  unsavedLeaves,
  type ApplyBridge,
} from "@/lib/assistant-tools";
import { emitDataChanged } from "@/lib/data-events";
import type { AppRoute } from "@/lib/routing";

type Batch = { calls: PendingToolCall[]; results: Map<string, unknown> };

export type AssistantApi = {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  messages: ChatMessage[];
  /** Text of the reply currently streaming in. */
  streaming: string;
  busy: boolean;
  /** Short label of what the assistant is doing right now. */
  activity: string | null;
  error: string | null;
  /** Memory / profile proposals waiting for the user's decision. */
  proposals: PendingToolCall[];
  send: (text: string) => Promise<void>;
  stop: () => void;
  clear: () => Promise<void>;
  approve: (call: PendingToolCall, edited?: Record<string, unknown>) => Promise<void>;
  decline: (call: PendingToolCall) => void;
  /** Apply mode registers how the assistant may drive the open form. */
  registerApply: (getBridge: () => ApplyBridge | null) => () => void;
  /** True when the current route is Apply mode. */
  inApply: boolean;
};

const AssistantContext = createContext<AssistantApi | null>(null);

export function useAssistant(): AssistantApi {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error("useAssistant must be used inside <AssistantProvider>");
  return ctx;
}

/** Same, but returns null outside a provider (tests, isolated pages). */
export function useAssistantOptional(): AssistantApi | null {
  return useContext(AssistantContext);
}

const ACTIVITY_LABELS: Record<string, string> = {
  get_profile: "Reading your profile…",
  list_cvs: "Looking at your CVs…",
  get_cv_text: "Reading your CV…",
  list_jobs: "Checking your jobs…",
  get_job: "Reading the job…",
  recall_memory: "Checking memory…",
  navigate: "Opening the page…",
  apply_get_fields: "Reading the form…",
  apply_fill_fields: "Filling the form…",
  apply_attach_cv: "Attaching your CV…",
  apply_autofill_profile: "Autofilling from your profile…",
  apply_plan_answers: "Drafting application answers…",
  apply_focus_field: "Moving to the field…",
  propose_memory: "Preparing a suggestion…",
  propose_profile_update: "Preparing a suggestion…",
};

export function AssistantProvider({
  route,
  go,
  onProfileSaved,
  children,
}: {
  route: AppRoute;
  go: (route: AppRoute) => void;
  onProfileSaved?: (profile: UserProfile) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState("");
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<PendingToolCall[]>([]);

  const messagesRef = useRef<ChatMessage[]>([]);
  const routeRef = useRef(route);
  routeRef.current = route;
  const goRef = useRef(go);
  goRef.current = go;
  const profileSavedRef = useRef(onProfileSaved);
  profileSavedRef.current = onProfileSaved;
  const applyRef = useRef<(() => ApplyBridge | null) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const batchRef = useRef<Batch | null>(null);
  const loadedRef = useRef(false);

  const commit = useCallback((next: ChatMessage[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);
  const append = useCallback(
    (msgs: ChatMessage[]) => commit([...messagesRef.current, ...msgs]),
    [commit],
  );

  // Restore the saved conversation the first time the panel opens.
  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    api
      .assistantThread()
      .then((res) => {
        if (messagesRef.current.length === 0 && res.messages.length) commit(res.messages);
      })
      .catch(() => {});
  }, [open, commit]);

  const registerApply = useCallback((getBridge: () => ApplyBridge | null) => {
    applyRef.current = getBridge;
    return () => {
      if (applyRef.current === getBridge) applyRef.current = null;
    };
  }, []);

  const inApply = route.section === "apply";

  const context = useCallback(() => {
    const bridge = applyRef.current?.() ?? null;
    return {
      route: routeRef.current,
      apply: bridge
        ? { active: true, jobId: bridge.jobId, fieldCount: bridge.fields().length }
        : { active: false },
    };
  }, []);

  // `runTurn` and `finishBatch` call each other, so they live behind refs.
  const runTurnRef = useRef<() => Promise<void>>(async () => {});

  const finishBatch = useCallback(() => {
    const batch = batchRef.current;
    if (!batch) return;
    batchRef.current = null;
    append(
      batch.calls.map<ChatMessage>((c) => ({
        role: "tool",
        tool_call_id: c.id,
        content: JSON.stringify(batch.results.get(c.id) ?? { skipped: true }),
      })),
    );
    void runTurnRef.current();
  }, [append]);

  const completeCall = useCallback(
    (id: string, result: unknown) => {
      const batch = batchRef.current;
      if (!batch || batch.results.has(id)) return;
      batch.results.set(id, result);
      setProposals((list) => list.filter((p) => p.id !== id));
      if (batch.results.size >= batch.calls.length) finishBatch();
    },
    [finishBatch],
  );

  const handlePending = useCallback(
    async (calls: PendingToolCall[]) => {
      batchRef.current = { calls, results: new Map() };
      setProposals(calls.filter((c) => c.kind === "proposal"));
      for (const c of calls) {
        if (c.kind !== "client") continue;
        setActivity(ACTIVITY_LABELS[c.name] ?? "Working…");
        const result = await runClientTool(c.name, c.arguments, {
          go: (r) => goRef.current(r),
          apply: applyRef.current?.() ?? null,
        });
        completeCall(c.id, result);
      }
      // Only proposals left: stop spinning and wait for the user.
      if (batchRef.current) {
        setBusy(false);
        setActivity(null);
      }
    },
    [completeCall],
  );

  const runTurn = useCallback(async () => {
    setBusy(true);
    setError(null);
    setStreaming("");
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let pending: PendingToolCall[] = [];
    let finished = false;

    const onEvent = (ev: AssistantStreamEvent) => {
      switch (ev.type) {
        case "text":
          setStreaming((s) => s + ev.delta);
          break;
        case "status":
          setActivity(ACTIVITY_LABELS[ev.name] ?? "Working…");
          break;
        case "append":
          setStreaming("");
          append(ev.messages);
          break;
        case "pending":
          pending = ev.calls;
          break;
        case "error":
          setError(ev.message);
          break;
        case "done":
          finished = true;
          break;
      }
    };

    try {
      await streamAssistantChat(
        { messages: messagesRef.current, context: context() },
        onEvent,
        ctrl.signal,
      );
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    setStreaming("");
    if (abortRef.current === ctrl) abortRef.current = null;

    if (pending.length && !ctrl.signal.aborted) {
      await handlePending(pending);
      return;
    }
    void finished;
    setBusy(false);
    setActivity(null);
  }, [append, context, handlePending]);
  runTurnRef.current = runTurn;

  const send = useCallback(
    async (text: string) => {
      const value = text.trim();
      if (!value || abortRef.current) return;
      // A new message replaces anything still waiting on a decision.
      if (batchRef.current) {
        const batch = batchRef.current;
        for (const c of batch.calls) {
          if (!batch.results.has(c.id)) batch.results.set(c.id, { skipped: true, note: "The user moved on." });
        }
        setProposals([]);
        const doneMsgs = batch.calls.map<ChatMessage>((c) => ({
          role: "tool",
          tool_call_id: c.id,
          content: JSON.stringify(batch.results.get(c.id)),
        }));
        batchRef.current = null;
        append(doneMsgs);
      }
      append([{ role: "user", content: value }]);
      await runTurn();
    },
    [append, runTurn],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setActivity(null);
    setStreaming("");
  }, []);

  const clear = useCallback(async () => {
    stop();
    batchRef.current = null;
    setProposals([]);
    commit([]);
    setError(null);
    await api.clearAssistantThread().catch(() => {});
  }, [stop, commit]);

  const approve = useCallback(
    async (call: PendingToolCall, edited?: Record<string, unknown>) => {
      const args = { ...call.arguments, ...(edited ?? {}) } as Record<string, any>;
      if (call.name === "propose_memory") {
        const bridge = applyRef.current?.() ?? null;
        const res = await api.saveMemory({
          kind: args.kind,
          key: String(args.key ?? ""),
          value: String(args.value ?? ""),
          source: bridge ? "apply" : "chat",
          jobId: bridge?.jobId ?? null,
        });
        emitDataChanged("memory");
        completeCall(call.id, { saved: true, memory: { kind: res.memory.kind, key: res.memory.key } });
      } else if (call.name === "propose_profile_update") {
        const patch = args.patch as Record<string, unknown>;
        const state = await api.updateProfile(patch as Partial<UserProfile>);
        profileSavedRef.current?.(state.profile);
        emitDataChanged("profile");
        // Only report success for what the profile really holds now.
        const missing = unsavedLeaves(patch, state.profile);
        if (missing.length) {
          completeCall(call.id, {
            saved: false,
            error: `Some values weren't stored: ${missing.slice(0, 6).join(", ")}. Check the field names and try again.`,
          });
        } else {
          completeCall(call.id, { saved: true, savedTo: profileSectionsFor(patch) });
        }
      } else if (call.name === "propose_preferences_update") {
        const res = await api.applyPreferences(args.patch as Record<string, unknown>);
        emitDataChanged("preferences");
        completeCall(call.id, {
          saved: true,
          savedTo: [{ part: "preferences", label: "Discover → Job preferences" }],
          preferences: res.preferences,
        });
      } else {
        throw new Error("Unknown suggestion.");
      }
    },
    [completeCall],
  );

  const decline = useCallback(
    (call: PendingToolCall) => completeCall(call.id, { declined: true }),
    [completeCall],
  );

  const toggle = useCallback(() => setOpen((o) => !o), []);

  const value = useMemo<AssistantApi>(
    () => ({
      open,
      setOpen,
      toggle,
      messages,
      streaming,
      busy,
      activity,
      error,
      proposals,
      send,
      stop,
      clear,
      approve,
      decline,
      registerApply,
      inApply,
    }),
    [open, toggle, messages, streaming, busy, activity, error, proposals, send, stop, clear, approve, decline, registerApply, inApply],
  );

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}
