import { afterEach, describe, expect, it, vi } from "vitest";
import { apiUrl, bridgeBaseUrl } from "./api";

describe("bridgeBaseUrl / apiUrl", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    // Drop any Tauri marker left on window.
    // @ts-expect-error test cleanup
    delete window.__TAURI_INTERNALS__;
  });

  it("keeps relative /api paths in browser (Vite proxy)", () => {
    expect(bridgeBaseUrl()).toBe("");
    expect(apiUrl("/api/health")).toBe("/api/health");
    expect(apiUrl("api/jobs")).toBe("/api/jobs");
  });

  it("prefixes the local bridge origin inside Tauri", () => {
    // @ts-expect-error test fixture
    window.__TAURI_INTERNALS__ = {};
    expect(bridgeBaseUrl()).toBe("http://127.0.0.1:1470");
    expect(apiUrl("/api/health")).toBe("http://127.0.0.1:1470/api/health");
    expect(apiUrl("api/jobs")).toBe("http://127.0.0.1:1470/api/jobs");
  });

  it("passes absolute http(s) URLs through", () => {
    // @ts-expect-error test fixture
    window.__TAURI_INTERNALS__ = {};
    expect(apiUrl("https://example.com/x")).toBe("https://example.com/x");
  });
});
