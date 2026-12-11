import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useAppearance } from "@/lib/appearance";
import { resolvedTheme, type Theme } from "@/lib/theme";
import { DENSITIES, FONTS, PALETTES, type PaletteInfo } from "@/lib/themes";
import { cn } from "@/lib/utils";

const MODES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

/** Tiny mock of the app drawn with the palette's own swatches. */
export function ThemePreview({
  palette,
  mode,
  className,
}: {
  palette: PaletteInfo;
  mode: "light" | "dark";
  className?: string;
}) {
  const [surface, card, accent, text] = palette.preview[mode];
  return (
    <div
      className={cn("relative h-24 overflow-hidden rounded-xl border border-black/10", className)}
      style={{ background: surface }}
      aria-hidden
    >
      <div className="absolute inset-x-3 top-3 h-12 rounded-lg p-2" style={{ background: card }}>
        <div className="h-1.5 w-1/2 rounded-full" style={{ background: text, opacity: 0.8 }} />
        <div className="mt-1.5 h-1.5 w-3/4 rounded-full" style={{ background: text, opacity: 0.25 }} />
        <div className="mt-2 h-2.5 w-10 rounded-full" style={{ background: accent }} />
      </div>
      <div
        className="absolute bottom-2 left-1/2 flex -translate-x-1/2 gap-1 rounded-full px-2 py-1"
        style={{ background: card }}
      >
        <span className="size-2 rounded-full" style={{ background: accent }} />
        <span className="size-2 rounded-full" style={{ background: text, opacity: 0.25 }} />
        <span className="size-2 rounded-full" style={{ background: text, opacity: 0.25 }} />
      </div>
    </div>
  );
}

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
  const resolved = resolvedTheme(a.mode);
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

      <Group title="Theme" hint="Colors, corner roundness and feel. Changes apply instantly.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" role="radiogroup" aria-label="Theme">
          {PALETTES.map((p) => {
            const on = a.palette === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => a.setPalette(p.id)}
                className={cn(
                  "group rounded-2xl border bg-card p-3 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  on ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-primary/40 hover:shadow-md",
                )}
              >
                <ThemePreview palette={p} mode={resolved} />
                <div className="mt-3 flex items-center justify-between gap-2 px-1">
                  <div>
                    <p className="text-sm font-semibold">{p.label}</p>
                    <p className="text-xs text-muted-foreground">{p.tagline}</p>
                  </div>
                  {on ? (
                    <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-3.5" />
                    </span>
                  ) : null}
                </div>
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
