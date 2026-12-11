import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STEPS = ["Welcome", "Profile", "Filters", "Portals", "Ready"] as const;

export function WizardChrome({
  step,
  title,
  description,
  children,
  error,
  backLabel = "Back",
  nextLabel = "Continue",
  onBack,
  onNext,
  nextDisabled,
  busy,
  extraActions,
}: {
  step: number;
  title: string;
  description?: string;
  children: ReactNode;
  error?: string | null;
  backLabel?: string;
  nextLabel?: string;
  onBack?: () => void;
  onNext?: () => void;
  nextDisabled?: boolean;
  busy?: boolean;
  extraActions?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-xl">
        <div className="mb-8">
          <div className="text-sm font-medium tracking-tight">Project X</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Local setup · step {step} of {STEPS.length}
          </p>
          <ol className="mt-4 flex gap-1.5" aria-label="Setup progress">
            {STEPS.map((label, i) => {
              const n = i + 1;
              const active = n === step;
              const done = n < step;
              return (
                <li key={label} className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "h-1 rounded-full transition-colors",
                      active || done ? "bg-foreground" : "bg-muted",
                    )}
                    title={label}
                  />
                </li>
              );
            })}
          </ol>
        </div>

        <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        ) : null}

        {error ? (
          <p className="mt-4 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <div className="mt-6">{children}</div>

        <div className="mt-8 flex flex-wrap items-center gap-2">
          {onBack ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBack}
              disabled={busy}
            >
              {backLabel}
            </Button>
          ) : (
            <span />
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {extraActions}
            {onNext ? (
              <Button
                type="button"
                size="sm"
                onClick={onNext}
                disabled={busy || nextDisabled}
              >
                {busy ? "Working…" : nextLabel}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
