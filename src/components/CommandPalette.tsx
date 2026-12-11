import { useMemo, useState } from "react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { formatChord, type ShortcutDef } from "@/lib/shortcuts";
import { KbdHint } from "@/components/Kbd";

export type PaletteCommand = {
  id: string;
  label: string;
  group: string;
  keywords?: string;
  shortcut?: string[];
  run: () => void;
};

export function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: PaletteCommand[];
}) {
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const map = new Map<string, PaletteCommand[]>();
    for (const cmd of commands) {
      const list = map.get(cmd.group) || [];
      list.push(cmd);
      map.set(cmd.group, list);
    }
    return [...map.entries()];
  }, [commands]);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <Command
        shouldFilter
        className="rounded-xl"
        onKeyDown={(e) => {
          if (e.key === "Escape") onOpenChange(false);
        }}
      >
        <CommandInput
          placeholder="Type a command or search…"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
          <CommandEmpty>No matching commands.</CommandEmpty>
          {groups.map(([group, items]) => (
            <CommandGroup key={group} heading={group}>
              {items.map((item) => (
                <CommandItem
                  key={item.id}
                  value={`${item.label} ${item.keywords || ""} ${item.group}`}
                  onSelect={() => {
                    onOpenChange(false);
                    setQuery("");
                    // Defer so dialog closes before navigation side-effects.
                    queueMicrotask(() => item.run());
                  }}
                >
                  <span className="flex-1 truncate">{item.label}</span>
                  {item.shortcut?.length ? (
                    <CommandShortcut>
                      <KbdHint keys={item.shortcut} />
                    </CommandShortcut>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
        <div className="flex items-center justify-between border-t border-border px-3 py-1.5 text-[10px] text-muted-foreground">
          <span>Navigate with ↑↓ · Enter to run</span>
          <KbdHint keys={["Esc"]} />
        </div>
      </Command>
    </CommandDialog>
  );
}

export function shortcutsToPalette(
  shortcuts: ShortcutDef[],
  extra: PaletteCommand[] = [],
): PaletteCommand[] {
  const fromShortcuts: PaletteCommand[] = shortcuts
    .filter((s) => s.group !== "Hidden")
    .map((s) => ({
      id: s.id,
      label: s.label,
      group: s.group,
      shortcut: s.keys[0] ? formatChord(s.keys[0]) : undefined,
      run: s.run,
    }));
  return [...fromShortcuts, ...extra];
}
