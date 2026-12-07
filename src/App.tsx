import { useEffect, useState } from "react";
import { Building2, Filter, Radar, Inbox } from "lucide-react";
import { api } from "./api";
import { PortalsPage } from "./pages/PortalsPage";
import { FiltersPage } from "./pages/FiltersPage";
import { ScanPage } from "./pages/ScanPage";
import { InboxPage } from "./pages/InboxPage";
import { cn } from "@/lib/utils";

type Tab = "portals" | "filters" | "scan" | "inbox";

const NAV: { id: Tab; label: string; icon: typeof Building2 }[] = [
  { id: "portals", label: "Portals", icon: Building2 },
  { id: "filters", label: "Filters", icon: Filter },
  { id: "scan", label: "Scan", icon: Radar },
  { id: "inbox", label: "Inbox", icon: Inbox },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("portals");
  const [meta, setMeta] = useState<string>("");

  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  useEffect(() => {
    api
      .health()
      .then((h) => setMeta(h.dataRoot))
      .catch(() => setMeta("Bridge offline — run npm run bridge"));
  }, []);

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="sticky top-0 flex h-screen w-52 shrink-0 flex-col border-r border-border bg-sidebar px-3 py-4">
        <div className="mb-6 px-2">
          <div className="text-sm font-medium tracking-tight">Project X</div>
        </div>
        <nav className="flex flex-col gap-0.5" aria-label="Primary">
          {NAV.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors",
                tab === id
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              {label}
            </button>
          ))}
        </nav>
        <div className="mt-auto truncate px-2 pt-4 font-mono text-[10px] text-muted-foreground">
          {meta}
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-x-hidden">
        <div className="mx-auto max-w-5xl px-5 py-6 sm:px-6">
          {tab === "portals" && <PortalsPage />}
          {tab === "filters" && <FiltersPage />}
          {tab === "scan" && <ScanPage onGoInbox={() => setTab("inbox")} />}
          {tab === "inbox" && <InboxPage />}
        </div>
      </main>
    </div>
  );
}
