"use client";

import Image from "next/image";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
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
  Settings,
  LogOut,
  Menu,
  X,
  ExternalLink,
} from "lucide-react";
import { PushBell } from "@/components/PushBell";
import { ShopStatusHeaderToggle } from "@/components/admin/ShopStatusHeaderToggle";
import { cn } from "@/lib/utils/cn";

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  /** Extra paths that also light this item (e.g. the new-order route). */
  also?: string[];
}

const sections: { title?: string; items: NavItem[] }[] = [
  { items: [{ href: "/admin", label: "Dashboard", icon: LayoutDashboard }] },
  {
    title: "Sell",
    items: [
      { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
      { href: "/admin/delivery", label: "Delivery", icon: Bike },
      { href: "/admin/invoices", label: "Invoices", icon: FileText },
    ],
  },
  {
    title: "Stock",
    items: [
      { href: "/admin/products", label: "Products", icon: Package },
      { href: "/admin/purchases", label: "Purchases", icon: Truck },
      { href: "/admin/categories", label: "Categories", icon: Tags },
      { href: "/admin/suppliers", label: "Suppliers", icon: Building2 },
    ],
  },
  {
    title: "Money",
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
    items: [
      { href: "/admin/customers", label: "Customers", icon: Contact },
      { href: "/admin/users", label: "Users", icon: Users },
      { href: "/admin/hostels", label: "Hostels", icon: Store },
    ],
  },
  { items: [{ href: "/admin/settings", label: "Settings", icon: Settings }] },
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
        "relative flex h-8 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] transition-colors",
        on ? "bg-surface-2 text-fg" : "text-fg-2 hover:bg-surface-2/60 hover:text-fg"
      )}
    >
      {on && <span aria-hidden className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent" />}
      <Icon className={cn("size-4 shrink-0", on ? "text-fg" : "text-fg-3")} strokeWidth={1.75} />
      <span className="truncate">{item.label}</span>
      {pending && !active && <span aria-hidden className="ml-auto size-1.5 rounded-full bg-fg-3" />}
    </span>
  );
}

function Brand({ shopName }: { shopName: string }) {
  return (
    <Link href="/admin" className="focus-ring flex min-w-0 items-center gap-2.5 rounded-control">
      <span className="relative size-8 shrink-0 overflow-hidden rounded-[9px] ring-1 ring-white/10">
        <Image src="/FlopShop.webp" alt="" fill sizes="32px" className="object-cover" priority />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-medium leading-tight text-fg">{shopName}</span>
        <span className="block text-xs leading-tight text-fg-3">Admin</span>
      </span>
    </Link>
  );
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const activeHref = useActiveHref();
  return (
    <nav className="flex flex-col gap-5 px-3 py-4">
      {sections.map((section, i) => (
        <div key={section.title ?? `s${i}`} className="flex flex-col gap-0.5">
          {section.title && <p className="mb-1.5 px-2.5 text-xs text-fg-3">{section.title}</p>}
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
    "focus-ring flex h-8 w-full items-center gap-2.5 rounded-control px-2.5 text-[13.5px] text-fg-2 transition-colors hover:bg-surface-2/60 hover:text-fg";
  return (
    <div className="flex flex-col gap-0.5 border-t border-line p-3">
      <Link href="/" className={row}>
        <ExternalLink className="size-4 text-fg-3" strokeWidth={1.75} /> View store
      </Link>
      <form action="/auth/signout" method="post">
        <button className={row}>
          <LogOut className="size-4 text-fg-3" strokeWidth={1.75} /> Sign out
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

function Avatar({ user, size = 28 }: { user: AdminUser | null; size?: number }) {
  const initial = (user?.name?.[0] || user?.email?.[0] || "A").toUpperCase();
  return (
    <span
      className="grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-3 text-xs font-medium text-fg ring-1 ring-white/10"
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

/**
 * The console chrome: a fixed sidebar on desktop, a top bar with a drawer on
 * phones. Shop open/closed and push notifications live in the top bar on every
 * size, since they are the two things checked most often.
 */
export function AdminShell({
  shopName = "FlopShop",
  user,
  children,
}: {
  shopName?: string;
  user: AdminUser | null;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Close the drawer whenever the route changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <div className="min-h-dvh bg-canvas text-fg">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-canvas lg:flex">
        <div className="flex h-14 shrink-0 items-center px-5">
          <Brand shopName={shopName} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NavList />
        </div>
        <FooterLinks />
      </aside>

      {/* Phone / tablet drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="fade-in absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="layer-in absolute inset-y-0 left-0 flex w-[17rem] max-w-[85vw] flex-col border-r border-line-2 bg-canvas">
            <div className="flex h-14 shrink-0 items-center justify-between pl-5 pr-3">
              <Brand shopName={shopName} />
              <button
                onClick={() => setOpen(false)}
                aria-label="Close menu"
                className="focus-ring grid size-9 place-items-center rounded-control text-fg-2 hover:bg-surface-2 hover:text-fg"
              >
                <X className="size-4" />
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
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-canvas/90 px-3 backdrop-blur-md sm:px-6 lg:px-8">
          <button
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            className="focus-ring grid size-9 place-items-center rounded-control text-fg-2 hover:bg-surface-2 hover:text-fg lg:hidden"
          >
            <Menu className="size-5" />
          </button>
          <div className="min-w-0 lg:hidden">
            <Brand shopName={shopName} />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <ShopStatusHeaderToggle />
            <PushBell />
            <Link href="/profile" aria-label="Your profile" className="focus-ring ml-1 rounded-full">
              <Avatar user={user} />
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-3 pb-16 pt-5 sm:px-6 sm:pt-7 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
