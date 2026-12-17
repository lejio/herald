/**
 * What a headless worker needs — CLI-agnostic capability records.
 * Ported from career-ops-ref/web/src/lib/worker-capabilities.mjs for Herald.
 */

/** @typedef {false|"search"|"fetch"} WebAccess */
/** @typedef {{ writes: boolean, network: WebAccess }} Capabilities */

export const CAPS = Object.freeze({
  localReadOnly: Object.freeze({ writes: false, network: false }),
  webSearchOnly: Object.freeze({ writes: false, network: "search" }),
  networkReadOnly: Object.freeze({ writes: false, network: "fetch" }),
  workspaceWrite: Object.freeze({ writes: true, network: "fetch" }),
});

/** Worker kinds Herald dispatches. */
export const KNOWN_KINDS = Object.freeze([
  "evaluate",
  "pdf",
  "cover",
  "triage",
  "auto-filter",
  "apply-draft",
]);

const KIND_CAPABILITIES = Object.freeze({
  evaluate: CAPS.networkReadOnly,
  pdf: CAPS.localReadOnly,
  cover: CAPS.networkReadOnly,
  triage: CAPS.localReadOnly,
  "auto-filter": CAPS.localReadOnly,
  "apply-draft": CAPS.localReadOnly,
});

/**
 * @param {string} kind
 * @returns {Capabilities}
 */
export function capabilitiesFor(kind) {
  return Object.hasOwn(KIND_CAPABILITIES, kind)
    ? KIND_CAPABILITIES[kind]
    : CAPS.localReadOnly;
}
