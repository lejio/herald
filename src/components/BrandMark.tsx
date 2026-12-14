import { cn } from "@/lib/utils";

type Props = {
  className?: string;
  size?: number;
  alt?: string;
};

/** Herald wordmark (black on white). */
export function BrandMark({ className, size = 32, alt = "Herald" }: Props) {
  return (
    <img
      src="/herald-mark.svg"
      width={size}
      height={size}
      alt={alt}
      className={cn("shrink-0 rounded-md object-contain bg-white", className)}
      draggable={false}
    />
  );
}
