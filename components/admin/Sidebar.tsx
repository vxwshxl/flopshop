"use client";

import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  ShoppingBag,
  Bike,
  FileText,
  Package,
  Tags,
  Truck,
  Building2,
  BookOpen,
  BarChart3,
  PieChart,
  ArrowDownToLine,
  Wallet,
  Contact,
  Users,
  Store,
  Hotel,
  Eye,
  Settings,
  LogOut,
  Menu,
  X,
  User as UserIcon,
} from "lucide-react";
import { PushBell } from "@/components/PushBell";
import { ShopStatusHeaderToggle } from "@/components/admin/ShopStatusHeaderToggle";
import { cn } from "@/lib/utils/cn";
import type { Hue } from "@/components/admin/hues";
import { lockScroll } from "@/lib/utils/scroll-lock";

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  /** Extra paths that also light this item (e.g. the new-order route). */
  also?: string[];
}

const sections: { title?: string; hue: Hue; items: NavItem[] }[] = [
  {
    title: "Overview",
    hue: "gold",
    items: [
      { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
      { href: "/admin/impressions", label: "Impressions", icon: Eye },
    ],
  },
  {
    title: "Sell",
    hue: "sky",
    items: [
      { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
      { href: "/admin/delivery", label: "Delivery", icon: Bike },
      { href: "/admin/invoices", label: "Invoices", icon: FileText },
    ],
  },
  {
    title: "Stock",
    hue: "jade",
    items: [
      { href: "/admin/products", label: "Products", icon: Package },
      { href: "/admin/purchases", label: "Purchases", icon: Truck },
      { href: "/admin/categories", label: "Categories", icon: Tags },
      { href: "/admin/suppliers", label: "Suppliers", icon: Building2 },
    ],
  },
  {
    title: "Money",
    hue: "plum",
    items: [
      { href: "/admin/cashbook", label: "Cash book", icon: BookOpen },
      { href: "/admin/reports", label: "Reports", icon: BarChart3 },
      { href: "/admin/shareholders", label: "Shareholders", icon: PieChart },
      { href: "/admin/withdrawals", label: "Withdrawals", icon: ArrowDownToLine },
      { href: "/admin/wallet", label: "Wallets", icon: Wallet },
    ],
  },
  {
    title: "People",
    hue: "teal",
    items: [
      { href: "/admin/customers", label: "Customers", icon: Contact },
      { href: "/admin/users", label: "Users", icon: Users },
      { href: "/admin/hostels", label: "Hostels", icon: Hotel },
    ],
  },
  { hue: "brick", items: [{ href: "/admin/settings", label: "Settings", icon: Settings }] },
];

const allHrefs = sections.flatMap((s) => s.items.map((i) => i.href));

/** Longest matching href wins, so nested routes light only their own item. */
function useActiveHref() {
  const pathname = usePathname();
  return useMemo(() => {
    let best: string | null = null;
    for (const href of allHrefs) {
      const hit = href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);
      if (hit && (best === null || href.length > best.length)) best = href;
    }
    return best;
  }, [pathname]);
}

/**
 * One nav row. Its own component so it can read `useLinkStatus()` — admin
 * pages are dynamic, and lighting the clicked row at once keeps the sidebar
 * from looking stuck while the next page loads.
 */
function NavRow({ item, active }: { item: NavItem; active: boolean }) {
  const { pending } = useLinkStatus();
  const Icon = item.icon;
  const on = active || pending;
  return (
    <span
      className={cn(
        "flex h-9 items-center gap-3 rounded-control px-3 text-sm transition-colors",
        on ? "bg-accent font-medium text-accent-ink" : "text-fg-2 hover:bg-surface-2 hover:text-fg",
        pending && !active && "opacity-80"
      )}
    >
      <Icon className={cn("size-4 shrink-0", !on && "text-[var(--h-text)]")} />
      <span className="truncate">{item.label}</span>
    </span>
  );
}

/** The original FlopShop wordmark: logo tile + bold two-tone name. */
function Brand({ className }: { className?: string }) {
  return (
    <Link href="/admin" className={cn("focus-ring flex min-w-0 items-center gap-2.5 rounded-control", className)}>
      <span className="relative size-9 shrink-0 overflow-hidden rounded-lg ring-1 ring-white/10">
        <Image src="/FlopShop.webp" alt="FlopShop logo" fill sizes="36px" className="object-cover" priority />
      </span>
      <span className="truncate text-lg font-extrabold tracking-tight">
        <span className="text-accent">Flop</span>
        <span className="text-white">Shop</span>
      </span>
    </Link>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const activeHref = useActiveHref();
  return (
    <nav className="flex flex-col gap-4 px-3 py-4">
      {sections.map((section, i) => (
        <div key={section.title ?? `s${i}`} className={cn("flex flex-col gap-0.5", `hue-${section.hue}`)}>
          {section.title && (
            <p className="mb-1 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-fg-3">{section.title}</p>
          )}
          {section.items.map((item) => (
            <Link key={item.href} href={item.href} onClick={onNavigate} className="focus-ring block rounded-control">
              <NavRow item={item} active={item.href === activeHref} />
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

function FooterLinks() {
  const row =
    "focus-ring flex h-9 w-full items-center gap-3 rounded-control px-3 text-sm text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg";
  return (
    <div className="flex flex-col gap-0.5 border-t border-line p-3">
      <Link href="/" className={row}>
        <Store className="size-4 text-[#f5c518]" /> View store
      </Link>
      <form action="/auth/signout" method="post">
        <button className={row}>
          <LogOut className="size-4 text-[#ff7a59]" /> Sign out
        </button>
      </form>
    </div>
  );
}

export interface AdminUser {
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}

function Avatar({ user, size = 36 }: { user: AdminUser | null; size?: number }) {
  const initial = (user?.name?.[0] || user?.email?.[0] || "A").toUpperCase();
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent text-sm font-bold text-accent-ink ring-2 ring-accent/70 transition-shadow hover:ring-accent"
      style={{ width: size, height: size }}
    >
      {user?.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
      ) : (
        initial
      )}
    </span>
  );
}

function AccountMenu({ user }: { user: AdminUser | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const item = "flex h-9 items-center gap-3 rounded-control px-3 text-sm text-fg-2 transition-colors hover:bg-surface-3 hover:text-fg";
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((v) => !v)} aria-label="Account" aria-expanded={open} className="focus-ring grid rounded-full">
        <Avatar user={user} />
      </button>
      {open && (
        <div className="layer-in absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-panel border border-line-2 bg-surface shadow-[0_16px_40px_-12px_rgba(0,0,0,0.8)]">
          <div className="flex items-center gap-3 border-b border-line p-4">
            <Avatar user={user} size={40} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{user?.name ?? "Admin"}</p>
              <p className="truncate text-xs text-fg-3">{user?.email}</p>
            </div>
          </div>
          <div className="flex flex-col gap-0.5 p-2">
            <Link href="/orders" onClick={() => setOpen(false)} className={item}>
              <Package className="size-4" /> My orders
            </Link>
            <Link href="/profile" onClick={() => setOpen(false)} className={item}>
              <UserIcon className="size-4" /> Profile
            </Link>
            <Link href="/delivery" onClick={() => setOpen(false)} className={item}>
              <Truck className="size-4" /> Delivery panel
            </Link>
            <Link href="/" onClick={() => setOpen(false)} className={item}>
              <Store className="size-4" /> View store
            </Link>
          </div>
          <form action="/auth/signout" method="post" className="border-t border-line p-2">
            <button className={cn(item, "w-full text-danger hover:text-danger")}>
              <LogOut className="size-4" /> Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/**
 * The console chrome, laid out like the original FlopShop admin: a full-width
 * header (brand, alerts, open/closed, account) over a fixed sidebar. On
 * phones the sidebar becomes a drawer opened from the header.
 */
export function AdminShell({
  user,
  children,
}: {
  shopName?: string;
  user: AdminUser | null;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const unlock = lockScroll();
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock();
    };
  }, [open]);

  return (
    <div className="min-h-dvh bg-canvas text-fg">
      <header className="sticky top-0 z-40 h-16 border-b border-white/10 bg-black/80 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">
          <Brand className="gap-2 sm:gap-2.5" />
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <PushBell />
            <ShopStatusHeaderToggle />
            <AccountMenu user={user} />
            <button
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              className="focus-ring grid size-9 place-items-center rounded-lg text-white hover:bg-white/10 sm:ml-1 lg:hidden"
            >
              <Menu className="size-6" />
            </button>
          </div>
        </div>
      </header>

      {/* Desktop sidebar, under the header */}
      <aside className="fixed bottom-0 left-0 top-16 z-30 hidden w-60 flex-col border-r border-line bg-canvas lg:flex">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NavList />
        </div>
        <FooterLinks />
      </aside>

      {/* Phone / tablet drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="fade-in absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="layer-in absolute inset-y-0 right-0 flex w-[17rem] max-w-[85vw] flex-col border-l border-line-2 bg-canvas">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
              <Brand />
              <button
                onClick={() => setOpen(false)}
                aria-label="Close menu"
                className="focus-ring grid size-10 place-items-center rounded-control text-fg-2 hover:bg-surface-2 hover:text-fg"
              >
                <X className="size-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <NavList onNavigate={() => setOpen(false)} />
            </div>
            <FooterLinks />
          </aside>
        </div>
      )}

      <div className="lg:pl-60">
        <main className="mx-auto w-full max-w-[1440px] px-3 pb-16 pt-5 sm:px-6 sm:pt-7 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
