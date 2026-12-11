import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatChord, type ShortcutDef } from "@/lib/shortcuts";
import { KbdHint } from "@/components/Kbd";

export function ShortcutsHelp({
  open,
  onOpenChange,
  shortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortcuts: ShortcutDef[];
}) {
  const groups = new Map<string, ShortcutDef[]>();
  for (const s of shortcuts) {
    if (s.group === "Hidden") continue;
    const list = groups.get(s.group) || [];
    list.push(s);
    groups.set(s.group, list);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle className="text-sm">Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <div className="max-h-80 space-y-4 overflow-y-auto pr-1">
          {[...groups.entries()].map(([group, items]) => (
            <section key={group}>
              <h3 className="mb-1.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                {group}
              </h3>
              <ul className="space-y-1">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-foreground/90">{item.label}</span>
                    <KbdHint
                      keys={item.keys[0] ? formatChord(item.keys[0]) : []}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
