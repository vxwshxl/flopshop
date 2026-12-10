import type { CSSProperties } from "react";
import type { ProductDetails } from "@/lib/types";

export const DEFAULT_IMAGE_POSITION = { x: 50, y: 50, scale: 1 };

/**
 * Inline style that frames a product image inside its square container exactly
 * as it was adjusted in the admin form (pan via object-position, zoom via
 * scale). Defaults to a plain centered cover, matching the old behaviour.
 */
export function imagePositionStyle(details: ProductDetails | null | undefined): CSSProperties {
  const p = details?.image_position ?? DEFAULT_IMAGE_POSITION;
  return {
    objectFit: "cover",
    objectPosition: `${p.x}% ${p.y}%`,
    transform: p.scale !== 1 ? `scale(${p.scale})` : undefined,
    transformOrigin: `${p.x}% ${p.y}%`,
  };
}

/**
 * Our own Supabase Storage bucket, the only remote source the image optimiser
 * may fetch from (next.config.ts). Anything else — a pasted Drive link, a URL
 * from another site — is rendered as-is.
 */
const OWN_STORAGE = "https://flopsupa.okhrang.com/storage/v1/object/public/";

/** True when next/image may resize this src: local files and our own bucket. */
export function canOptimize(src: string | null | undefined): boolean {
  if (!src) return false;
  return src.startsWith("/") || src.startsWith(OWN_STORAGE);
}
