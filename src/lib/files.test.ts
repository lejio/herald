import { describe, expect, it } from "vitest";
import { base64ToBlob, bytesToBase64, formatSize } from "./files";

describe("files", () => {
  it("encodes small and chunk-spanning inputs", () => {
    expect(bytesToBase64(new TextEncoder().encode("hello"))).toBe("aGVsbG8=");
    const big = new Uint8Array(0x8000 * 2 + 5).fill(65);
    expect(atob(bytesToBase64(big))).toBe("A".repeat(big.length));
  });

  it("formats sizes", () => {
    expect(formatSize(12)).toBe("12 B");
    expect(formatSize(2048)).toBe("2 KB");
    expect(formatSize(3 * 1024 * 1024)).toBe("3.0 MB");
  });

  it("round-trips base64 to a typed blob", () => {
    const blob = base64ToBlob(bytesToBase64(new TextEncoder().encode("hi")), "text/plain");
    expect(blob.size).toBe(2);
    expect(blob.type).toBe("text/plain");
  });
});
