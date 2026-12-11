import { Toaster as Sonner, type ToasterProps } from "sonner";
import { resolvedTheme } from "@/lib/theme";
import { useAppearance } from "@/lib/appearance";

export function Toaster(props: ToasterProps) {
  const { mode } = useAppearance();
  return (
    <Sonner
      theme={resolvedTheme(mode)}
      position="bottom-center"
      offset={88}
      closeButton={false}
      toastOptions={{
        classNames: {
          toast:
            "!rounded-2xl !border !border-border !bg-popover !text-popover-foreground !shadow-xl",
          description: "!text-muted-foreground",
        },
      }}
      {...props}
    />
  );
}
