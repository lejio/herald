/**
 * Translate worker capabilities into Codex permission flags.
 * Codex-focused port of career-ops-ref/web/src/lib/cli-fencing.mjs.
 */

const CODEX_READ_ONLY = "read-only";
const CODEX_WORKSPACE_WRITE = "workspace-write";

const CODEX_PERMISSION_TOKENS = Object.freeze([
  "-s",
  "--sandbox",
  "--ask-for-approval",
  "--search",
  "--dangerously-bypass-approvals-and-sandbox",
  "--yolo",
  "--approve-for-me",
  "--not-so-yolo",
  "--full-auto",
]);

const CODEX_PERMISSION_CONFIG_KEYS = Object.freeze([
  "sandbox_mode",
  "sandbox_workspace_write.",
  "approval_policy",
  "web_search",
  "features.web_search_request",
]);

function setsCodexPermissionKey(payload) {
  const key = payload.split("=")[0].trim();
  return CODEX_PERMISSION_CONFIG_KEYS.some((policyKey) =>
    policyKey.endsWith(".") ? key.startsWith(policyKey) : key === policyKey,
  );
}

function codexConfigPayload(arg) {
  if (arg.startsWith("--config=")) return arg.slice("--config=".length);
  if (arg.startsWith("-c") && arg.length > 2) return arg.slice(2);
  return arg;
}

function codexSandboxMode({ writes, network }) {
  return writes || network === "fetch" ? CODEX_WORKSPACE_WRITE : CODEX_READ_ONLY;
}

function codexGlobalFencingFlags({ network }) {
  return ["--ask-for-approval", "never", ...(network ? ["--search"] : [])];
}

function codexExecFencingFlags(capabilities) {
  const mode = codexSandboxMode(capabilities);
  const flags = ["-c", `sandbox_mode=${mode}`];
  if (mode === CODEX_WORKSPACE_WRITE && capabilities.network === "fetch") {
    flags.push("-c", "sandbox_workspace_write.network_access=true");
  }
  return flags;
}

function assertCodexArgvUnfenced(args) {
  const spelled = args
    .slice(0, -1)
    .find(
      (arg) =>
        CODEX_PERMISSION_TOKENS.includes(arg.split("=")[0]) ||
        (arg.startsWith("-s") && arg.length > 2) ||
        setsCodexPermissionKey(codexConfigPayload(arg)),
    );
  if (spelled !== undefined) {
    throw new Error(
      `cli-fencing: codex argv already spells ${JSON.stringify(spelled)}. ` +
        "Permission belongs to the capability record, not the call site.",
    );
  }
}

/**
 * Insert Codex fencing into an argv that ends with a prompt after `exec`.
 * @param {string[]} args
 * @param {{ writes: boolean, network: false|"search"|"fetch" }} capabilities
 * @returns {string[]}
 */
export function fenceCodexArgs(args, capabilities) {
  assertCodexArgvUnfenced(args);
  const exec = args.indexOf("exec");
  if (exec === -1 || exec === args.length - 1) {
    throw new Error(
      `cli-fencing: codex argv must contain an "exec" subcommand followed by a prompt, got ${JSON.stringify(args)}.`,
    );
  }
  return [
    ...args.slice(0, exec),
    ...codexGlobalFencingFlags(capabilities),
    "exec",
    ...codexExecFencingFlags(capabilities),
    ...args.slice(exec + 1),
  ];
}

/**
 * @param {string} cliId
 * @param {string[]} args
 * @param {{ writes: boolean, network: false|"search"|"fetch" }} capabilities
 * @returns {string[]}
 */
export function fenceArgs(cliId, args, capabilities) {
  if (cliId === "codex") return fenceCodexArgs(args, capabilities);
  return args;
}

/**
 * @param {{ cliId: string, cliName?: string, capabilities: { writes: boolean, network: false|"search"|"fetch" } }} run
 */
export function fencingReport({ cliId, cliName, capabilities }) {
  const name = cliName || cliId;
  if (cliId !== "codex") {
    return {
      level: "none",
      notice: `${name} is unfenced — this agent runs with its default access`,
    };
  }
  if (!capabilities.writes && capabilities.network === "fetch") {
    return {
      level: "partial",
      notice:
        `${name} partial fence: opening handed URLs requires workspace-write alongside network — writes are confined to the project folder`,
    };
  }
  return { level: "full", notice: null };
}
