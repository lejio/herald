import { isTauriApp } from "@/lib/native-apply";

/** Reveal a file or folder in Finder (desktop app only). */
export async function revealPath(path: string): Promise<boolean> {
  if (!isTauriApp()) return false;
  try {
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
    return true;
  } catch {
    return false;
  }
}

/** Open an http(s) link in the user's browser. */
export async function openExternal(url: string): Promise<void> {
  if (isTauriApp()) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      return;
    } catch {
      /* fall through */
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
