/** Map a click on the scaled preview image to page (viewport) coordinates. */
export function mapPreviewClick(
  click: { clientX: number; clientY: number },
  rect: { left: number; top: number; width: number; height: number },
  viewport: { w: number; h: number },
): { x: number; y: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = ((click.clientX - rect.left) / rect.width) * viewport.w;
  const y = ((click.clientY - rect.top) / rect.height) * viewport.h;
  if (x < 0 || y < 0 || x > viewport.w || y > viewport.h) return null;
  return { x: Math.round(x), y: Math.round(y) };
}
