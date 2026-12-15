import { Component, type ErrorInfo, type ReactNode } from "react";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";

type Props = {
  children: ReactNode;
};

type State = {
  error: Error | null;
};

/**
 * Last-resort UI when a render throw would otherwise blank the window
 * (common after a bad bridge response in the packaged app).
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Herald UI crashed:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-foreground">
        <BrandMark size={48} className="rounded-xl" alt="" />
        <div className="max-w-md space-y-2 text-center">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="text-sm text-muted-foreground">
            Herald hit an unexpected error. Reload the window, or check that the
            local bridge is running.
          </p>
          <p className="break-words font-mono text-xs text-destructive">
            {this.state.error.message}
          </p>
        </div>
        <Button type="button" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
}
