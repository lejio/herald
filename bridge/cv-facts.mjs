/**
 * Hard fact gate for tailored CV text: every numeric/metric claim in the
 * proposed summary (and optional bullets) must appear in the master CV text.
 * Port-inspired by career-ops verify-cv-facts, simplified for PX master JSON.
 */

/** Flatten master CV into searchable plain text. */
export function masterToPlainText(master = {}) {
  const parts = [];
  const push = (v) => {
    if (v == null) return;
    if (Array.isArray(v)) {
      for (const x of v) push(x);
      return;
    }
    if (typeof v === "object") {
      for (const x of Object.values(v)) push(x);
      return;
    }
    const s = String(v).trim();
    if (s) parts.push(s);
  };
  push(master.summary);
  push(master.headline);
  push(master.experience);
  push(master.projects);
  push(master.education);
  push(master.skills);
  push(master.certifications);
  push(master.awards);
  return parts.join("\n").toLowerCase();
}

/** Extract metric-like tokens: numbers with optional %, $, k, m, x. */
export function extractMetricClaims(text) {
  const s = String(text || "");
  const found = new Set();
  const re =
    /\$?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?:\s*[kmb%x])?|\$?\d+(?:\.\d+)?(?:\s*%|\s*[kmbx]\b)/gi;
  for (const m of s.matchAll(re)) {
    const token = m[0].replace(/\s+/g, "").toLowerCase();
    // Skip plain years / tiny integers with no unit — too noisy for a hard gate.
    if (/^\d{4}$/.test(token)) continue;
    if (/^\d{1,2}$/.test(token)) continue;
    if (token) found.add(token);
  }
  return [...found];
}

/**
 * @param {{ summary?: string, bullets?: string[] }} tailored
 * @param {Record<string, unknown>} master
 * @returns {{ ok: true } | { ok: false, violations: string[] }}
 */
export function verifyCvFacts(tailored, master) {
  const source = masterToPlainText(master);
  const claims = [
    ...extractMetricClaims(tailored?.summary),
    ...(tailored?.bullets || []).flatMap((b) => extractMetricClaims(b)),
  ];
  const violations = [];
  for (const claim of claims) {
    // Normalize: strip $ and commas for a softer contains check.
    const soft = claim.replace(/[$,]/g, "");
    const ok =
      source.includes(claim) ||
      source.includes(soft) ||
      source.includes(claim.replace(/x$/, "")) ||
      (soft.endsWith("k") && source.includes(soft.slice(0, -1)));
    if (!ok) violations.push(claim);
  }
  if (violations.length) return { ok: false, violations };
  return { ok: true };
}
