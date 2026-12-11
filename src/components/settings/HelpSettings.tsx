import { Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TOURS, useTours } from "@/lib/tours";

export function HelpSettings() {
  const tours = useTours();
  return (
    <div className="space-y-6">
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {TOURS.map((t) => (
          <li key={t.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {t.title}
                {tours.hasSeen(t.id) ? (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">Seen</span>
                ) : null}
              </p>
              <p className="text-sm text-muted-foreground">{t.description}</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => tours.start(t.id)}>
              <Play /> {tours.hasSeen(t.id) ? "Replay" : "Start"}
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        Some tours point at things on a specific page. If a step is missing, open that page and
        use <strong>Tour this page</strong> from the command palette (Cmd K).
      </p>
      <Button variant="ghost" size="sm" onClick={tours.resetAll}>
        <RotateCcw /> Mark all tours as unseen
      </Button>
    </div>
  );
}
