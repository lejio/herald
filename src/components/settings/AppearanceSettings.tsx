import { Monitor, Moon, Sun } from "lucide-react";
import { useAppearance } from "@/lib/appearance";
import { type Theme } from "@/lib/theme";
import { DENSITIES, FONTS } from "@/lib/themes";
import { cn } from "@/lib/utils";

const MODES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function AppearanceSettings() {
  const a = useAppearance();
  return (
    <div className="space-y-8">
      <Group title="Mode" hint="Light, dark, or follow your Mac.">
        <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Mode">
          {MODES.map(({ value, label, icon: Icon }) => {
            const on = a.mode === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => a.setMode(value)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  on
                    ? "border-primary bg-accent text-accent-foreground ring-1 ring-primary/40"
                    : "border-border bg-card hover:bg-muted",
                )}
              >
                <Icon className="size-4" />
                {label}
              </button>
            );
          })}
        </div>
      </Group>

      <div className="grid gap-8 sm:grid-cols-2">
        <Group title="Density" hint="How much fits on screen.">
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Density">
            {DENSITIES.map((d) => (
              <button
                key={d.value}
                type="button"
                role="radio"
                aria-checked={a.density === d.value}
                onClick={() => a.setDensity(d.value)}
                className={cn(
                  "rounded-xl border px-4 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  a.density === d.value ? "border-primary bg-accent" : "border-border bg-card hover:bg-muted",
                )}
              >
                <p className="text-sm font-medium">{d.label}</p>
                <p className="text-xs text-muted-foreground">{d.hint}</p>
              </button>
            ))}
          </div>
        </Group>
        <Group title="Font" hint="The typeface used everywhere.">
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Font">
            {FONTS.map((f) => (
              <button
                key={f.value}
                type="button"
                role="radio"
                aria-checked={a.font === f.value}
                onClick={() => a.setFont(f.value)}
                className={cn(
                  "rounded-xl border px-4 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  a.font === f.value ? "border-primary bg-accent" : "border-border bg-card hover:bg-muted",
                )}
              >
                <p className="text-sm font-medium">{f.label}</p>
                <p className="text-xs text-muted-foreground">{f.sample}</p>
              </button>
            ))}
          </div>
        </Group>
      </div>
    </div>
  );
}
