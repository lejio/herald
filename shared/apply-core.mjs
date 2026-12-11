/**
 * Apply core: page-side scripts and pure helpers shared by the Node bridge
 * (Obscura / Chrome CDP flow) and the frontend (embedded Tauri webview).
 *
 * Page-side functions are serialized with `Function.prototype.toString` and run
 * inside the page, so they must be fully self-contained.
 */

export class ApplyError extends Error {
  /** @param {string} message @param {number} [status] @param {string} [code] */
  constructor(message, status = 400, code = "APPLY_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Page-side helpers. These are serialized into the page by `page.evaluate`, so
// they must be fully self-contained (no closures over module scope).
// ---------------------------------------------------------------------------

/** Mark and describe fillable form fields + the submit control. */
export function scanApplicationForm(maxFields) {
  const clean = (s) =>
    String(s == null ? "" : s)
      .replace(/\s+/g, " ")
      .trim();
  const stripStar = (s) => clean(String(s).replace(/[*✱]+\s*$/, ""));
  const textOfLabel = (lab) => {
    if (!lab) return "";
    const c = lab.cloneNode(true);
    c.querySelectorAll("input,select,textarea,button").forEach((n) => n.remove());
    return clean(c.textContent);
  };
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  };
  const labelOf = (el) => {
    const ids = el.getAttribute("aria-labelledby");
    if (ids) {
      const t = ids
        .split(/\s+/)
        .map((id) => {
          const n = document.getElementById(id);
          return n ? clean(n.textContent) : "";
        })
        .join(" ");
      if (clean(t)) return clean(t);
    }
    if (el.labels && el.labels.length) {
      const t = textOfLabel(el.labels[0]);
      if (t) return t;
    }
    const aria = clean(el.getAttribute("aria-label"));
    if (aria) return aria;
    const wrap = textOfLabel(el.closest("label"));
    if (wrap) return wrap;
    const box = el.closest("div,li,p,fieldset");
    if (box) {
      const lab = box.querySelector("label,legend");
      const t = textOfLabel(lab);
      if (t) return t;
    }
    return (
      clean(el.getAttribute("placeholder")) ||
      clean(el.getAttribute("name")) ||
      clean(el.getAttribute("id"))
    );
  };
  const groupLabelOf = (el) => {
    const fs = el.closest("fieldset");
    if (fs) {
      const lg = fs.querySelector("legend");
      if (lg && clean(lg.textContent)) return clean(lg.textContent);
    }
    const rg = el.closest("[role=radiogroup],[role=group]");
    if (rg) {
      const aria = clean(rg.getAttribute("aria-label"));
      if (aria) return aria;
      const ids = rg.getAttribute("aria-labelledby");
      if (ids) {
        const n = document.getElementById(ids.split(/\s+/)[0]);
        if (n && clean(n.textContent)) return clean(n.textContent);
      }
    }
    const box = el.closest("div,li,p");
    const parent = box && box.parentElement;
    if (parent) {
      const lab = Array.from(parent.children).find((c) => /^(LABEL|LEGEND)$/.test(c.tagName));
      const t = textOfLabel(lab);
      if (t) return t;
    }
    return "";
  };
  const requiredOf = (el, rawLabel) =>
    Boolean(el.required) ||
    el.getAttribute("aria-required") === "true" ||
    /[*✱]\s*$/.test(rawLabel || "");

  document
    .querySelectorAll("[data-px-field],[data-px-submit],[data-px-apply]")
    .forEach((n) => {
      n.removeAttribute("data-px-field");
      n.removeAttribute("data-px-submit");
      n.removeAttribute("data-px-apply");
    });

  const SKIP_TYPES = new Set(["hidden", "submit", "button", "image", "reset"]);
  const fields = [];
  const seenRadio = new Map();
  const els = Array.from(document.querySelectorAll("input,select,textarea"));
  for (const el of els) {
    if (fields.length >= maxFields) break;
    const tag = el.tagName.toLowerCase();
    const type = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : tag;
    if (SKIP_TYPES.has(type)) continue;
    if (el.disabled) continue;
    const isFile = type === "file";
    if (!isFile && !isVisible(el)) continue;
    // Skip search / honeypot-looking inputs.
    const nm = (el.getAttribute("name") || "") + " " + (el.getAttribute("id") || "");
    if (/honeypot|captcha|g-recaptcha|hcaptcha/i.test(nm)) continue;
    if (el.getAttribute("tabindex") === "-1" && !isFile && !isVisible(el)) continue;

    const rect = el.getBoundingClientRect();
    const base = {
      name: el.getAttribute("name") || el.getAttribute("id") || "",
      autocomplete: el.getAttribute("autocomplete") || "",
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      },
    };

    if (type === "radio") {
      const gkey = (el.form ? "f" : "") + ":" + (el.getAttribute("name") || "");
      const optLabel = textOfLabel(el.labels && el.labels[0]) || clean(el.value);
      let f = seenRadio.get(gkey);
      if (!f) {
        const rawGroup = groupLabelOf(el) || labelOf(el);
        f = {
          ...base,
          index: fields.length,
          kind: "radio",
          label: stripStar(rawGroup),
          required: requiredOf(el, rawGroup),
          options: [],
          value: "",
        };
        seenRadio.set(gkey, f);
        fields.push(f);
      }
      f.options.push({ value: el.value, label: optLabel || el.value });
      if (el.checked) f.value = el.value;
      el.setAttribute("data-px-field", String(f.index));
      continue;
    }

    const rawLabel = labelOf(el);
    const f = {
      ...base,
      index: fields.length,
      kind:
        type === "select"
          ? "select"
          : type === "textarea"
            ? "textarea"
            : type === "checkbox"
              ? "checkbox"
              : isFile
                ? "file"
                : ["email", "tel", "url", "number", "date", "month", "time", "password"].includes(type)
                  ? type
                  : "text",
      label: stripStar(rawLabel),
      required: requiredOf(el, rawLabel),
      value: "",
    };
    if (f.kind === "select") {
      f.options = Array.from(el.options).map((o) => ({
        value: o.value,
        label: clean(o.textContent),
      }));
      f.value = el.value;
    } else if (f.kind === "checkbox") {
      f.value = Boolean(el.checked);
    } else if (f.kind === "file") {
      f.value = (el.files && el.files[0] && el.files[0].name) || "";
      f.unsupported = true;
    } else if (f.kind === "password") {
      f.value = "";
      f.unsupported = true;
    } else {
      f.value = el.value || "";
    }
    el.setAttribute("data-px-field", String(f.index));
    fields.push(f);
  }

  // Submit control: prefer one inside the first field's form.
  let submit = null;
  const firstEl = document.querySelector("[data-px-field]");
  const scope = (firstEl && firstEl.form) || document;
  const SUBMIT_RE = /^(submit|send|apply|finish|complete)\b|submit application|send application/i;
  const cands = Array.from(
    scope.querySelectorAll("button, input[type=submit], input[type=button], [role=button]"),
  ).filter((b) => isVisible(b) && !b.disabled);
  let btn =
    cands.find(
      (b) =>
        (b.tagName === "BUTTON" && (b.getAttribute("type") || "submit").toLowerCase() === "submit") ||
        (b.tagName === "INPUT" && b.getAttribute("type") === "submit"),
    ) || cands.find((b) => SUBMIT_RE.test(clean(b.innerText || b.value || b.getAttribute("aria-label"))));
  if (btn) {
    btn.setAttribute("data-px-submit", "1");
    submit = clean(btn.innerText || btn.value || btn.getAttribute("aria-label")) || "Submit";
  }

  return {
    fields,
    submit,
    title: document.title || "",
    url: location.href,
    viewport: { w: window.innerWidth || 1280, h: window.innerHeight || 720 },
  };
}

/** Find an Apply-like control / embedded ATS frame when no form is visible yet. */
export function findApplyEntry() {
  const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const APPLY_RE =
    /^(apply( now| today| for this (job|role|position)| to this (job|role|position))?|start (your )?application|i.?m interested|i am interested)\b/i;
  const isVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  };
  const frame = Array.from(document.querySelectorAll("iframe[src]"))
    .map((f) => f.src)
    .find((s) =>
      /greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com/i.test(s),
    );
  const cands = Array.from(document.querySelectorAll("a, button, [role=button]")).filter(isVisible);
  const el = cands.find((c) =>
    APPLY_RE.test(clean(c.innerText || c.getAttribute("aria-label") || c.getAttribute("title"))),
  );
  if (el) el.setAttribute("data-px-apply", "1");
  return {
    frameSrc: frame || null,
    href: el && el.tagName === "A" ? el.href : null,
    hasControl: Boolean(el),
  };
}

/** Collect validation hints + page text after a submit attempt. */
export function readSubmitOutcome() {
  const controls = Array.from(document.querySelectorAll("input,select,textarea"));
  const invalid = controls
    .filter((n) => {
      if (n.getAttribute("aria-invalid") === "true") return true;
      try {
        return typeof n.checkValidity === "function" && !n.checkValidity() && n.type !== "hidden";
      } catch {
        return false;
      }
    })
    .map((n) => {
      const id = n.getAttribute("id");
      const lab = (id && document.querySelector(`label[for="${id}"]`)) || n.closest("label");
      return String((lab && lab.textContent) || n.getAttribute("name") || "field")
        .replace(/\s+/g, " ")
        .trim();
    });
  return {
    url: location.href,
    text: (document.body && document.body.innerText) || "",
    invalid,
  };
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested).
// ---------------------------------------------------------------------------

/** @param {string} url */
export function assertHttpUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    throw new ApplyError("This job has no valid application URL", 400);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new ApplyError("Only http(s) application links can be opened", 400);
  }
  return u.href;
}

/**
 * Map a detected field to a profile value, or "" when there's no safe match.
 * @param {{ kind: string, label?: string, name?: string, autocomplete?: string }} field
 * @param {Record<string, string>} profile
 */
export function matchProfileValue(field, profile) {
  if (!field || !profile) return "";
  if (!["text", "email", "tel", "url", "textarea"].includes(field.kind)) return "";
  const hay = `${field.label || ""} ${field.name || ""} ${field.autocomplete || ""}`
    .toLowerCase()
    .replace(/[_-]+/g, " ");
  const has = (re) => re.test(hay);
  const full = [profile.firstName, profile.middleName, profile.lastName]
    .filter(Boolean)
    .join(" ");

  if (has(/linked ?in/)) return profile.linkedin || "";
  if (has(/git ?hub/)) return profile.github || "";
  if (has(/e ?mail/)) return profile.email || "";
  if (has(/phone|mobile|\btel\b|telephone/)) return profile.phone || "";
  if (has(/first name|given name|\bfname\b/)) return profile.firstName || "";
  if (has(/last name|family name|surname|\blname\b/)) return profile.lastName || "";
  if (has(/middle name/)) return profile.middleName || "";
  if (has(/\b(full|legal|your|candidate) name\b|^\s*name\s*$/)) return full;
  if (has(/website|portfolio|personal (site|page)|\burl\b/)) return profile.website || "";
  if (has(/\b(current )?(location|city)\b|where are you (located|based)/)) {
    return profile.location || "";
  }
  return "";
}

const SUCCESS_RE =
  /thank you for (applying|your (application|interest))|application (has been |was )?(submitted|received|sent)|we.?ve received your application|successfully submitted/i;

/**
 * @param {{ before: string, outcome: { url: string, text: string, invalid: string[] } }} p
 */
export function classifySubmitOutcome({ before, outcome }) {
  if (outcome.invalid?.length) {
    return {
      outcome: "blocked",
      message: `The form reported problems with: ${outcome.invalid.slice(0, 5).join(", ")}`,
    };
  }
  if (SUCCESS_RE.test(outcome.text || "")) {
    return { outcome: "submitted", message: "The page confirms your application was submitted." };
  }
  if (outcome.url && before && outcome.url !== before) {
    return {
      outcome: "unconfirmed",
      message: "The page changed after submitting, but no confirmation was detected. Check the preview or open the original.",
    };
  }
  return {
    outcome: "unconfirmed",
    message: "Submitted, but no confirmation message was detected.",
  };
}

// ---------------------------------------------------------------------------
// Page-side actions for the embedded webview. Unlike Chrome over CDP there is
// no native keyboard / file-chooser access, so values are applied with DOM
// events. They must run synchronously (the host does not await Promises).
// ---------------------------------------------------------------------------

/**
 * Apply one value to the field(s) matching `selector`.
 * @param {string} selector
 * @param {string} kind detected field kind
 * @param {string | boolean} value
 * @returns {{ ok: boolean, reason?: string }}
 */
export function applyFieldValue(selector, kind, value) {
  const fire = (el, types) => {
    for (const t of types) el.dispatchEvent(new Event(t, { bubbles: true }));
  };
  // Assign through the prototype setter so React's value tracker sees the change.
  const setNative = (el, v) => {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, v);
    else el.value = v;
  };
  const els = Array.from(document.querySelectorAll(selector));
  if (!els.length) return { ok: false, reason: "missing" };

  if (kind === "radio") {
    const want = String(value == null ? "" : value);
    const el = els.find((n) => n.value === want);
    if (!el) return { ok: false, reason: "no such option" };
    if (!el.checked) el.click();
    return { ok: true };
  }

  const el = els[0];
  if (kind === "checkbox") {
    const want = value === true || value === "true";
    if (Boolean(el.checked) !== want) el.click();
    return { ok: true };
  }
  if (kind === "select") {
    const want = String(value == null ? "" : value);
    if (!el.options) return { ok: false, reason: "not a select" };
    if (!Array.from(el.options).some((o) => o.value === want)) {
      return { ok: false, reason: "no such option" };
    }
    setNative(el, want);
    fire(el, ["input", "change"]);
    return { ok: true };
  }
  if (kind === "file" || kind === "password") {
    return { ok: false, reason: "unsupported" };
  }

  const text = String(value == null ? "" : value);
  el.focus();
  setNative(el, text);
  try {
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }),
    );
  } catch {
    fire(el, ["input"]);
  }
  fire(el, ["change"]);
  return { ok: true };
}

/** Scroll a field into view and focus it. */
export function focusFieldElement(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.scrollIntoView({ block: "center" });
  if (typeof el.focus === "function") el.focus();
  return true;
}

/** Click the first element matching `selector`. */
export function clickElement(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.click();
  return true;
}

/**
 * Attach a file to a file input (or a dropzone wrapping one) by building a
 * `File` from base64 bytes and assigning it through a DataTransfer.
 * @param {string} selector
 * @param {string} name
 * @param {string} mime
 * @param {string} b64
 * @returns {{ ok: boolean, reason?: string, method?: string }}
 */
export function attachFile(selector, name, mime, b64) {
  let target = document.querySelector(selector);
  if (!target) return { ok: false, reason: "missing" };

  let file;
  let dt;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    file = new File([bytes], name, { type: mime });
    dt = new DataTransfer();
    dt.items.add(file);
  } catch (err) {
    return { ok: false, reason: "build: " + (err && err.message ? err.message : String(err)) };
  }

  const isFileInput = (n) =>
    n instanceof HTMLInputElement && String(n.type).toLowerCase() === "file";
  if (!isFileInput(target)) {
    const inner = target.querySelector && target.querySelector("input[type=file]");
    if (inner) target = inner;
  }

  if (isFileInput(target)) {
    try {
      target.files = dt.files;
    } catch (err) {
      return { ok: false, reason: "assign: " + (err && err.message ? err.message : String(err)) };
    }
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: target.files && target.files.length === 1, method: "input" };
  }

  // Dropzone widgets: synthesize the drag-and-drop sequence.
  for (const type of ["dragenter", "dragover", "drop"]) {
    let ev;
    try {
      ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
    } catch {
      ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "dataTransfer", { value: dt });
    }
    target.dispatchEvent(ev);
  }
  return { ok: true, method: "drop" };
}
