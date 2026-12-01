import * as React from "react";
import { cn } from "@/lib/utils/cn";

export type Tone = "neutral" | "accent" | "ok" | "warn" | "danger" | "info";

/** Text colour + faint wash per tone. Quiet by design: a dot and a word. */
export const TONE_STYLES: Record<Tone, string> = {
  neutral: "bg-white/[0.06] text-fg-2",
  accent: "bg-accent/12 text-accent",
  ok: "bg-ok/12 text-ok",
  warn: "bg-warn/12 text-warn",
  danger: "bg-danger/12 text-danger",
  info: "bg-info/12 text-info",
};

/**
 * Small status label. Pass `tone` for the semantic colour; `dot` adds the
 * leading status dot. Plain `className` still works for one-off styling.
 */
export function Badge({
  className,
  children,
  tone,
  dot = false,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone; dot?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium",
        tone ? TONE_STYLES[tone] : "border border-line-2 text-fg-2",
        className
      )}
      {...props}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
