"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  /** One line under the title. */
  description?: React.ReactNode;
  children: React.ReactNode;
  /** Pinned under the body — usually the action buttons. */
  footer?: React.ReactNode;
  className?: string;
}

/** Locks page scroll and closes on Escape while a layer is open. */
export function useLayer(open: boolean, onClose: () => void) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
}

function useMounted() {
  const [mounted, setMounted] = React.useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setMounted(true), []);
  return mounted;
}

/**
 * Centered dialog on desktop, bottom sheet on phones. Title, optional
 * description, scrolling body and a pinned footer.
 */
export function Modal({ open, onClose, title, description, children, footer, className }: ModalProps) {
  const mounted = useMounted();
  useLayer(open, onClose);
  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <div className="fade-in absolute inset-0 bg-black/70" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "layer-in relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-panel border border-line-2 bg-surface text-fg shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)] sm:rounded-panel",
          className
        )}
      >
        {title ? (
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <h2 className="text-[15px] font-medium text-fg">{title}</h2>
              {description && <p className="mt-1 text-[13px] text-fg-2">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="focus-ring -mr-1.5 grid size-8 shrink-0 place-items-center rounded-control text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="focus-ring absolute right-3 top-3 z-20 grid size-8 place-items-center rounded-control bg-black/50 text-white/80 transition-colors hover:bg-black/70 hover:text-white"
          >
            <X className="size-4" />
          </button>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer && (
          <div className="border-t border-line px-5 py-3">
            <div className="btn-row">{footer}</div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

/**
 * Slide-over panel from the right edge (full screen on phones). Used where the
 * admin works alongside a list — e.g. taking a new order without leaving Orders.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
}: ModalProps) {
  const mounted = useMounted();
  useLayer(open, onClose);
  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex justify-end">
      <div className="fade-in absolute inset-0 bg-black/60" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "sheet-in relative z-10 flex h-full w-full max-w-3xl flex-col border-l border-line-2 bg-canvas text-fg shadow-[-24px_0_60px_-24px_rgba(0,0,0,0.8)]",
          className
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            {title && <h2 className="text-base font-medium text-fg">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-fg-2">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="focus-ring -mr-1.5 grid size-9 shrink-0 place-items-center rounded-control text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>
        {footer && <div className="border-t border-line px-4 py-3 sm:px-6">{footer}</div>}
      </aside>
    </div>,
    document.body
  );
}
