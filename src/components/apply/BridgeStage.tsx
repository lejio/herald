import { useRef, useState } from "react";
import { MonitorUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ApplyState } from "@/components/apply/useApplySession";
import { mapPreviewClick } from "@/lib/apply-preview";

/**
 * Left-hand stage when the page isn't embedded (browser dev mode): a real
 * browser window sits beside the app, or a live preview of the hidden one.
 */
export function BridgeStage({ state }: { state: ApplyState }) {
  const { session, frame, visible, setVisible, placement, sendInput } = state;
  const imgRef = useRef<HTMLImageElement>(null);
  const [typeText, setTypeText] = useState("");

  function onPreviewClick(e: React.MouseEvent<HTMLImageElement>) {
    if (!session || !imgRef.current) return;
    const pt = mapPreviewClick(e, imgRef.current.getBoundingClientRect(), session.viewport);
    if (pt) sendInput({ type: "click", ...pt });
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-6">
      <div className="surface mx-auto flex w-full max-w-xl flex-col gap-3 p-6">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <MonitorUp className="size-5" />
        </span>
        <h2 className="text-lg font-semibold">
          {session?.visible ? "Open in its own browser window" : "Using the background browser"}
        </h2>
        {session?.visible ? (
          <p className="text-sm text-muted-foreground">
            Fill fields in the panel or directly in that window. Both stay in sync. Attach files,
            sign in, or solve any CAPTCHA there.
            {placement === "half"
              ? " There wasn't room beside this app, so the window opened on the right half of the screen. Drag or resize it to sit beside Project X."
              : placement === "unknown"
                ? " Couldn't measure this window, so the browser opened where it was last. Drag it beside Project X. It remembers the spot next time."
                : ""}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            The desktop app shows the page right here. In the browser you can also open it in a real
            window.
          </p>
        )}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={visible}
            onChange={(e) => setVisible(e.target.checked)}
          />
          Show browser window beside this app
        </label>
      </div>

      {session?.capabilities.screenshot ? (
        <div className="mx-auto w-full max-w-3xl space-y-2">
          {frame ? (
            <img
              ref={imgRef}
              src={`data:image/jpeg;base64,${frame.src}`}
              alt="Live application page"
              className="w-full cursor-pointer rounded-xl border border-border"
              onClick={onPreviewClick}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Loading preview…</p>
          )}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!typeText) return;
              sendInput({ type: "type", text: typeText }, () => setTypeText(""));
            }}
          >
            <Input
              value={typeText}
              onChange={(e) => setTypeText(e.target.value)}
              placeholder="Type into the focused element…"
              aria-label="Type into page"
            />
            <Button type="submit" variant="outline" disabled={!typeText}>
              Type
            </Button>
            <Button type="button" variant="ghost" onClick={() => sendInput({ type: "key", key: "Tab" })}>
              Tab
            </Button>
            <Button type="button" variant="ghost" onClick={() => sendInput({ type: "key", key: "Enter" })}>
              Enter
            </Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
