import { cn } from "@/lib/utils";
import { brandMarkSrc } from "@/lib/brand";
import { useAppearance } from "@/lib/appearance";

type Props = {
  className?: string;
  size?: number;
  alt?: string;
};

/** Herald wordmark — swaps light/dark assets with the resolved theme. */
export function BrandMark({ className, size = 32, alt = "Herald" }: Props) {
  const { mode } = useAppearance();
  return (
    <img
      src={brandMarkSrc(mode)}
      width={size}
      height={size}
      alt={alt}
      className={cn("shrink-0 rounded-md object-contain", className)}
      draggable={false}
    />
  );
}
