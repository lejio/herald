/**
 * One interface for the two ways an application page can be driven:
 *
 * - `embedded`: a native child webview inside the Tauri window (macOS app).
 * - `bridge`: the Node bridge over HTTP, using a Chrome window or the hidden
 *   Obscura browser (plain-browser dev mode, or when the embedded view is
 *   unavailable).
 *
 * `ApplyPanel` talks only to this interface.
 */

import {
  api,
  streamApply,
  type ApplyInputEvent,
  type ApplySession,
  type ApplyStreamEvent,
  type ApplyWindowRect,
} from "../api";
import {
  createNativeApply,
  defaultNativeDeps,
  isTauriApp,
  type NativeBounds,
} from "./native-apply";

export type ApplyStartOptions = {
  visible: boolean;
  placement: ApplyWindowRect | null;
  /** Placeholder rectangle for the embedded webview (logical px). */
  bounds: NativeBounds | null;
};

export type ApplyDriver = {
  embedded: boolean;
  start(
    job: { id: number; url: string; role?: string },
    opts: ApplyStartOptions,
  ): Promise<{ session: ApplySession }>;
  close(sid: string): Promise<unknown>;
  setField(sid: string, index: number, value: string | boolean): Promise<{ session: ApplySession }>;
  focusField(sid: string, index: number): Promise<{ session: ApplySession }>;
  fillFromProfile(sid: string): Promise<{ session: ApplySession; filled: number }>;
  submit(sid: string, body: { confirm: boolean; force?: boolean }): Promise<{ session: ApplySession }>;
  uploadResume(sid: string, index: number, cvId?: string): Promise<{ session: ApplySession }>;
  /** Open a combobox/select and attach discovered options onto the session field. */
  listFieldOptions(sid: string, index: number): Promise<{ session: ApplySession }>;
  input(sid: string, ev: ApplyInputEvent): Promise<{ session: ApplySession }>;
  stream(
    sid: string,
    onEvent: (ev: ApplyStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Embedded only: follow the placeholder / hide under overlays. */
  setBounds?(bounds: NativeBounds): Promise<unknown>;
  setVisible?(visible: boolean): Promise<unknown>;
};

export function createBridgeDriver(): ApplyDriver {
  return {
    embedded: false,
    start: (job, opts) =>
      api.startApply(job.id, { visible: opts.visible, placement: opts.placement }),
    close: (sid) => api.closeApply(sid),
    setField: (sid, index, value) => api.setApplyField(sid, index, value),
    focusField: (sid, index) => api.focusApplyField(sid, index),
    fillFromProfile: (sid) => api.fillApplyFromProfile(sid),
    submit: (sid, body) => api.submitApply(sid, body),
    uploadResume: (sid, index, cvId) => api.uploadApplyResume(sid, index, cvId),
    listFieldOptions: (sid, index) => api.listApplyFieldOptions(sid, index),
    input: (sid, ev) => api.applyInput(sid, ev),
    stream: (sid, onEvent, signal) => streamApply(sid, onEvent, signal),
  };
}

export function createEmbeddedDriver(): ApplyDriver {
  const native = createNativeApply(
    defaultNativeDeps({
      getProfile: async () => (await api.profile()).profile,
      getResume: async (cvId) => api.cvFile(cvId),
    }),
  );
  return {
    embedded: true,
    start: async (job, opts) => {
      if (!opts.bounds) throw new Error("The apply view isn't ready yet.");
      return {
        session: await native.start({
          jobId: job.id,
          url: job.url,
          role: job.role,
          bounds: opts.bounds,
        }),
      };
    },
    close: () => native.close(),
    setField: async (_sid, index, value) => ({ session: await native.setField(index, value) }),
    focusField: async (_sid, index) => ({ session: await native.focusField(index) }),
    fillFromProfile: async () => {
      const { filled, ...session } = await native.fillFromProfile();
      return { session, filled };
    },
    submit: async (_sid, body) => ({ session: await native.submit(body) }),
    uploadResume: async (_sid, index, cvId) => ({
      session: await native.uploadResume(index, cvId),
    }),
    listFieldOptions: async (_sid, index) => ({
      session: await native.listFieldOptions(index),
    }),
    input: async () => {
      throw new Error("Interact with the page directly.");
    },
    stream: (_sid, onEvent, signal) =>
      new Promise<void>((resolve) => {
        const off = native.subscribe((session) => onEvent({ type: "state", session }));
        const done = () => {
          off();
          resolve();
        };
        if (signal?.aborted) done();
        else signal?.addEventListener("abort", done, { once: true });
      }),
    setBounds: (b) => native.setBounds(b),
    setVisible: (v) => native.setVisible(v),
  };
}

/** Embedded webview inside the Tauri app; the bridge flow everywhere else. */
export function createApplyDriver(): ApplyDriver {
  return isTauriApp() ? createEmbeddedDriver() : createBridgeDriver();
}
