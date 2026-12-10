"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Plus, Minus, X, Search, ChevronDown, Package } from "lucide-react";
import toast from "react-hot-toast";
import { createManualOrderAction } from "@/app/admin/orders/actions";
import { Field, Amount, Leader, Receipt, ReceiptRule } from "@/components/admin/kit";
import { Segmented } from "@/components/admin/DataTable";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { Autocomplete } from "@/components/ui/autocomplete";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatCurrency, formatTime } from "@/lib/utils/formatters";
import { deliverySplit } from "@/lib/utils/orderHelpers";
import { canOptimize, imagePositionStyle } from "@/lib/utils/image";
import { cn } from "@/lib/utils/cn";
import type { Customer, OrderType, PaymentMethod, Product, Profile, SettingsMap } from "@/lib/types";

const inputTheme = "";

interface Line {
  product: Product;
  quantity: number;
  /** Editable unit price for this walk-in (defaults to the product price). */
  unitPrice: number;
}

/** The slice of a signed-up app user this form needs to bill them. */
export type ManualOrderUser = Pick<
  Profile,
  "id" | "full_name" | "email" | "phone" | "room_number" | "hostel_block"
>;

/**
 * Someone this order can be billed to. Walk-ins live in the `customers`
 * directory; app users are `profiles`. Both own a wallet, so both can pay by
 * credit — `kind` decides which wallet the charge lands on.
 */
type Account = {
  id: string;
  kind: "user" | "customer";
  name: string;
  phone: string;
  room: string;
  email: string | null;
};

/**
 * The order being typed, kept on this device so closing the sheet (to check the
 * Orders list), leaving the page or a reload doesn't throw it away. Cleared once
 * the order is completed or the admin starts over.
 */
const DRAFT_KEY = "flopshop:new-order-draft:v1";
/** A basket older than this is from an earlier shift, not the sale in hand. */
const DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000;

interface Draft {
  savedAt: number;
  lines: { id: string; quantity: number; unitPrice: number }[];
  customer: { name: string; phone: string; room: string };
  picked: { id: string; kind: Account["kind"] } | null;
  orderType: OrderType;
  cashIn: string;
  upiIn: string;
  creditIn: string;
  paymentPending: boolean;
  notes: string;
}

function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (!d || typeof d.savedAt !== "number" || Date.now() - d.savedAt > DRAFT_MAX_AGE_MS) {
      localStorage.removeItem(DRAFT_KEY);
      return null;
    }
    return d;
  } catch {
    return null;
  }
}

function formatRoom(block: string | null, room: string | null): string {
  if (block && room) return `${block}, Rm ${room}`;
  return room ?? "";
}

export function ManualOrderForm({
  products,
  customers,
  users = [],
  balances = {},
  dues = {},
  settings,
  layout = "page",
  onCreated,
}: {
  products: Product[];
  customers: Customer[];
  /** Signed-up app users, billable to their profile wallet. */
  users?: ManualOrderUser[];
  /** Wallet balance per account id (customer OR profile) — drives "Pay by credit". */
  balances?: Record<string, number>;
  /** Unpaid order balances per account id — shown the moment a customer is picked. */
  dues?: Record<string, { amount: number; count: number }>;
  settings: SettingsMap;
  /** "sheet" = single column inside the Orders slide-over. */
  layout?: "page" | "sheet";
  onCreated?: (order: { order_number: string }) => void;
}) {
  const router = useRouter();
  const currency = settings.currency_symbol ?? "₹";
  const deliveryFee = Number(settings.delivery_fee ?? 10);

  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  // Product picker menu. With no query it lists every in-stock item (opened by
  // the chevron or by focusing the field); typing narrows it.
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const queryRef = useRef<HTMLInputElement>(null);
  const [orderType, setOrderType] = useState<OrderType>("pickup");
  const [customer, setCustomer] = useState({ name: "", phone: "", room: "" });
  // Keyboard-highlighted row in the product search dropdown (↑/↓ move, Enter picks).
  const [productActive, setProductActive] = useState(0);

  // App users first — a walk-in who already has an account should be the obvious
  // pick, so their wallet is charged instead of a same-named walk-in record.
  const accounts = useMemo<Account[]>(
    () => [
      ...users.map((u) => ({
        id: u.id,
        kind: "user" as const,
        name: (u.full_name ?? u.email ?? "User").trim(),
        phone: u.phone ?? "",
        room: formatRoom(u.hostel_block, u.room_number),
        email: u.email,
      })),
      ...customers.map((c) => ({
        id: c.id,
        kind: "customer" as const,
        name: c.name,
        phone: c.phone ?? "",
        room: formatRoom(c.hostel_block, c.room_number),
        email: c.email,
      })),
    ],
    [users, customers]
  );

  // The account explicitly chosen from the dropdown. This is what disambiguates
  // an app user from a walk-in of the same name; typing alone can't.
  const [picked, setPicked] = useState<Account | null>(null);

  // Live suggestions across both directories, matched on name, phone or email.
  const accountMatches = useMemo(() => {
    const q = customer.name.trim().toLowerCase();
    if (!q) return [];
    return accounts
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.phone.toLowerCase().includes(q) ||
          (a.email ?? "").toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [accounts, customer.name]);

  // Who this order bills to: the explicit pick when the name still matches it,
  // else an exact (case-insensitive) name hit. Walk-ins win a tie so typing a
  // saved customer's name keeps behaving as it always has — to charge an app
  // user of the same name, pick them from the dropdown.
  const matchedAccount = useMemo(() => {
    const q = customer.name.trim().toLowerCase();
    if (!q) return undefined;
    if (picked && picked.name.trim().toLowerCase() === q) return picked;
    return (
      accounts.find((a) => a.kind === "customer" && a.name.toLowerCase() === q) ??
      accounts.find((a) => a.name.toLowerCase() === q)
    );
  }, [accounts, customer.name, picked]);

  function pickAccount(a: Account) {
    setCustomer({ name: a.name, phone: a.phone, room: a.room });
    setPicked(a);
  }

  // ── Payment ──────────────────────────────────────────────────────────────────
  // Three independent amount fields. Clicking a method button pre-fills the
  // full order total into that field (zeroing the other two) — but any field
  // can be freely adjusted afterwards for any split combination.
  const [cashIn, setCashIn] = useState("");
  const [upiIn, setUpiIn] = useState("");
  const [creditIn, setCreditIn] = useState("");

  // Pay later: goods handed over, payment (or part of it) collected later. The
  // cash / UPI / wallet fields then hold what's paid now, by each method.
  const [paymentPending, setPaymentPending] = useState(false);

  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  // A repeat of a basket already booked minutes ago, held for the admin to
  // confirm or drop. `pending` keeps the exact payload so confirming re-sends
  // what was flagged rather than whatever the form looks like by then.
  const [duplicate, setDuplicate] = useState<{ order_number: string; created_at: string } | null>(null);
  const pending = useRef<OrderPayload | null>(null);
  // `saving` disables the button, but a state flag only takes effect on the next
  // render. This blocks a second submit in the same tick outright.
  const inFlight = useRef(false);

  // Typing searches everything (out-of-stock rows still show, disabled); with an
  // empty box the menu lists the full in-stock catalogue.
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) return products.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8);
    return products.filter((p) => p.current_stock > 0);
  }, [products, query]);

  const showResults = pickerOpen && results.length > 0;

  // Close the picker on an outside click.
  useEffect(() => {
    if (!pickerOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [pickerOpen]);

  function add(p: Product) {
    setLines((ls) => {
      const existing = ls.find((l) => l.product.id === p.id);
      if (existing)
        return ls.map((l) =>
          l.product.id === p.id ? { ...l, quantity: Math.min(l.quantity + 1, p.current_stock) } : l
        );
      return [...ls, { product: p, quantity: 1, unitPrice: Number(p.selling_price) }];
    });
    setQuery("");
    setPickerOpen(false);
  }

  function setQty(id: string, delta: number) {
    setLines((ls) =>
      ls
        .map((l) =>
          l.product.id === id
            ? { ...l, quantity: Math.max(0, Math.min(l.quantity + delta, l.product.current_stock)) }
            : l
        )
        .filter((l) => l.quantity > 0)
    );
  }

  function setPrice(id: string, value: string) {
    const v = Math.max(0, Number(value) || 0);
    setLines((ls) => ls.map((l) => (l.product.id === id ? { ...l, unitPrice: v } : l)));
  }

  function setQtyValue(id: string, value: string) {
    setLines((ls) =>
      ls.map((l) => {
        if (l.product.id !== id) return l;
        const n = Math.max(1, Math.min(Math.floor(Number(value) || 1), l.product.current_stock));
        return { ...l, quantity: n };
      })
    );
  }

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  // Mirrors createOrder's split so the total quoted here is the total saved —
  // including the free-delivery promo when the basket qualifies.
  const fee = deliverySplit(settings, orderType, subtotal).delivery_fee;
  const freeDelivery = orderType === "delivery" && fee === 0 && deliveryFee > 0;
  const total = subtotal + fee;

  // Wallet info for the matched customer.
  const creditBalance = matchedAccount ? balances[matchedAccount.id] ?? 0 : 0;
  const maxCredit = Math.min(creditBalance, total);

  // Parse the three amount fields (floor at 0).
  const cashNum = Math.max(Number(cashIn) || 0, 0);
  const upiNum = Math.max(Number(upiIn) || 0, 0);
  // Credit is also capped by the wallet balance (can't spend what you don't have).
  const creditNum = Math.min(Math.max(Number(creditIn) || 0, 0), creditBalance);

  const totalCollected = cashNum + upiNum + creditNum;

  // On pay later the three fields are what's paid now; the rest is owed.
  const paidNow = Math.min(totalCollected, total);
  const leftToCollect = Math.max(total - totalCollected, 0);

  // Overpay in cash → park excess in wallet (no change given).
  const overpay = !paymentPending && cashIn.trim() !== "" && cashNum > total - upiNum - creditNum
    ? Math.max(cashNum - (total - upiNum - creditNum), 0)
    : 0;

  // Derive the stored payment_method from what's been filled in.
  const hasCash = cashNum > 0;
  const hasUpi = upiNum > 0;
  const hasCredit = creditNum > 0;
  const derivedMethod: PaymentMethod = hasCredit
    ? "credit"
    : hasCash && hasUpi
      ? "split"
      : hasUpi
        ? "upi"
        : "cash";

  // Credit requires a linked account.
  const creditUsable = !hasCredit || (!!matchedAccount && creditBalance > 0);

  /**
   * Turning pay later on clears a full-total pre-fill (the Cash/UPI buttons) so
   * "paid now" starts at nothing; a partial amount already typed is kept.
   */
  function togglePayLater(on: boolean) {
    setPaymentPending(on);
    if (on && totalCollected >= total) {
      setCashIn("");
      setUpiIn("");
      setCreditIn("");
    }
  }

  /** Pre-fill one method's field with the full total, zeroing the others. */
  function pickMethod(m: "cash" | "upi" | "credit") {
    if (m === "cash") { setCashIn(String(total)); setUpiIn(""); setCreditIn(""); }
    if (m === "upi")  { setUpiIn(String(total));  setCashIn(""); setCreditIn(""); }
    if (m === "credit") {
      const fillCredit = Math.min(creditBalance, total);
      setCreditIn(String(fillCredit > 0 ? fillCredit : 0));
      setCashIn("");
      setUpiIn("");
    }
  }

  // ── Draft ────────────────────────────────────────────────────────────────────
  // Restore once on mount (after hydration, so server and client first renders
  // match), then mirror every change back. `restored` holds saving off until
  // the restore has committed, so the empty initial form never overwrites it.
  const restored = useRef(false);
  useEffect(() => {
    const d = readDraft();
    if (d) {
      const byId = new Map(products.map((p) => [p.id, p]));
      const restoredLines: Line[] = [];
      for (const l of d.lines ?? []) {
        const product = byId.get(l.id);
        // Sold out or removed since — drop it rather than book stock we lack.
        if (!product || product.current_stock <= 0) continue;
        restoredLines.push({
          product,
          quantity: Math.max(1, Math.min(Math.floor(l.quantity) || 1, product.current_stock)),
          unitPrice: Math.max(Number(l.unitPrice) || 0, 0),
        });
      }
      /* eslint-disable react-hooks/set-state-in-effect -- one-time restore after mount */
      setLines(restoredLines);
      setCustomer(d.customer ?? { name: "", phone: "", room: "" });
      setPicked(d.picked ? accounts.find((a) => a.id === d.picked!.id && a.kind === d.picked!.kind) ?? null : null);
      setOrderType(d.orderType === "delivery" ? "delivery" : "pickup");
      setCashIn(d.cashIn ?? "");
      setUpiIn(d.upiIn ?? "");
      setCreditIn(d.creditIn ?? "");
      setPaymentPending(!!d.paymentPending);
      setNotes(d.notes ?? "");
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    const id = requestAnimationFrame(() => {
      restored.current = true;
    });
    return () => cancelAnimationFrame(id);
    // Restore only once: later product/account refreshes must not rewind edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draftEmpty =
    lines.length === 0 &&
    !customer.name.trim() &&
    !customer.phone.trim() &&
    !customer.room.trim() &&
    !cashIn &&
    !upiIn &&
    !creditIn &&
    !paymentPending &&
    !notes.trim() &&
    orderType === "pickup";

  useEffect(() => {
    if (!restored.current) return;
    try {
      if (draftEmpty) {
        localStorage.removeItem(DRAFT_KEY);
        return;
      }
      const draft: Draft = {
        savedAt: Date.now(),
        lines: lines.map((l) => ({ id: l.product.id, quantity: l.quantity, unitPrice: l.unitPrice })),
        customer,
        picked: picked ? { id: picked.id, kind: picked.kind } : null,
        orderType,
        cashIn,
        upiIn,
        creditIn,
        paymentPending,
        notes,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* storage full or unavailable — the form still works, just unsaved */
    }
  }, [draftEmpty, lines, customer, picked, orderType, cashIn, upiIn, creditIn, paymentPending, notes]);

  const [confirmReset, setConfirmReset] = useState(false);

  function resetForm() {
    setLines([]);
    setQuery("");
    setCustomer({ name: "", phone: "", room: "" });
    setPicked(null);
    setCashIn("");
    setUpiIn("");
    setCreditIn("");
    setPaymentPending(false);
    setNotes("");
    setOrderType("pickup");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!lines.length) return toast.error("Add at least one product");
    if (!customer.name.trim()) return toast.error("Customer name is required");
    if (orderType === "delivery" && !customer.room.trim())
      return toast.error("Room is required for delivery");
    if (hasCredit && !matchedAccount)
      return toast.error("Pick a saved customer or app user to pay by credit");
    if (hasCredit && creditNum > creditBalance)
      return toast.error(`Wallet only has ${formatCurrency(creditBalance, currency)}`);

    // For credit orders the wallet covers (total − cash − upi).
    // paid_cash / paid_upi record the non-wallet legs.
    const paidCash = derivedMethod === "credit" ? cashNum : derivedMethod === "split" ? cashNum : 0;
    const paidUpi  = derivedMethod === "credit" ? upiNum  : derivedMethod === "split" ? upiNum  : 0;

    await send({
      items: lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity, unit_price: l.unitPrice })),
      order_type: orderType,
      customer_name: customer.name,
      customer_phone: customer.phone,
      customer_room: customer.room,
      // Billing an app user ties the order to their account.
      ...(matchedAccount?.kind === "user" ? { user_id: matchedAccount.id } : {}),
      payment_method: derivedMethod,
      // Split breakdown (cash + UPI, no credit).
      ...(derivedMethod === "split" ? { paid_cash: cashNum, paid_upi: upiNum } : {}),
      // Credit: wallet covers the difference; cash/UPI are the upfront legs.
      ...(derivedMethod === "credit" && matchedAccount
        ? {
            credit_owner:
              matchedAccount.kind === "user"
                ? { profileId: matchedAccount.id }
                : { customerId: matchedAccount.id },
            paid_cash: paidCash,
            paid_upi: paidUpi,
            // Paid in full: the wallet covers whatever cash/UPI didn't. Pay
            // later: the wallet pays only what was typed and the rest is owed.
            ...(paymentPending
              ? { credit_amount: creditNum, amount_paid: paidNow }
              : { amount_paid: total }),
          }
        : {}),
      payment_pending: paymentPending,
      ...(!hasCredit && paymentPending ? { amount_paid: paidNow } : {}),
      ...(overpay > 0 ? { overpay_to_wallet: overpay } : {}),
      notes,
    });
  }

  /**
   * Sends one attempt. A basket the server recognises as a repeat comes back
   * flagged rather than booked, and is re-sent only once the admin confirms.
   */
  async function send(payload: OrderPayload, allowDuplicate = false) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    const res = await createManualOrderAction(
      allowDuplicate ? { ...payload, allow_duplicate: true } : payload
    );
    inFlight.current = false;
    setSaving(false);

    if (!res.ok && res.duplicate) {
      pending.current = payload;
      setDuplicate(res.duplicate);
      return;
    }
    if (!res.ok || !res.order) return toast.error(res.error ?? "Failed to create order.");

    setDuplicate(null);
    pending.current = null;

    // Reset all fields (this also clears the saved draft).
    resetForm();

    const creditDeducted = creditNum;
    toast.success(
      `Order ${res.order.order_number} completed` +
        (paymentPending && leftToCollect > 0
          ? ` · ${formatCurrency(leftToCollect, currency)} to collect`
          : "") +
        (creditDeducted > 0 ? ` · ${formatCurrency(creditDeducted, currency)} deducted from wallet` : "") +
        (overpay > 0 ? ` · ${formatCurrency(overpay, currency)} added to wallet` : "")
    );
    router.refresh();
    onCreated?.(res.order);
  }

  const accountDues = matchedAccount ? dues[matchedAccount.id] : undefined;
  const sheet = layout === "sheet";
  const sectionTitle = "text-[13px] font-medium text-fg-2";
  const box = "rounded-panel border border-line bg-surface p-4 sm:p-5";

  const customerSection = (
    <section className={box}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Customer" className="sm:col-span-2">
          <Autocomplete
            required
            value={customer.name}
            onChange={(v) => setCustomer((c) => ({ ...c, name: v }))}
            items={accountMatches}
            getKey={(a) => `${a.kind}:${a.id}`}
            getLabel={(a) => a.name}
            onPick={pickAccount}
            renderRight={(a) => {
              const d = dues[a.id];
              const bal = balances[a.id] ?? 0;
              const parts = [a.kind === "user" ? "App user" : "Walk-in"];
              if (d) parts.push(`owes ${formatCurrency(Math.round(d.amount), currency)}`);
              else if (bal < 0) parts.push(`owes ${formatCurrency(Math.abs(bal), currency)}`);
              else if (bal > 0) parts.push(`${formatCurrency(bal, currency)} credit`);
              return parts.join(" · ");
            }}
            placeholder="Name, phone or email"
            inputClassName={inputTheme}
          />
        </Field>

        {matchedAccount && (
          <div className="flex flex-col gap-2 rounded-card border border-line bg-surface-2 px-3 py-2.5 sm:col-span-2">
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="text-fg">{matchedAccount.name}</span>
              <Badge tone="neutral">{matchedAccount.kind === "user" ? "App user" : "Walk-in"}</Badge>
              {matchedAccount.phone && <span className="font-mono text-xs text-fg-3">{matchedAccount.phone}</span>}
            </div>
            <Receipt className="gap-1.5">
              <Leader
                label={accountDues ? `Unpaid orders · ${accountDues.count}` : "Unpaid orders"}
                value={<Amount value={accountDues?.amount ?? 0} currency={currency} />}
                tone={accountDues ? "warn" : "muted"}
              />
              <Leader
                label={creditBalance < 0 ? "Wallet debt" : "Wallet credit"}
                value={<Amount value={Math.abs(creditBalance)} currency={currency} />}
                tone={creditBalance < 0 ? "warn" : creditBalance > 0 ? "ok" : "muted"}
              />
            </Receipt>
            {(accountDues || creditBalance < 0) && (
              <a
                href={`/admin/orders?pay=unsettled&q=${encodeURIComponent(matchedAccount.name)}`}
                target={sheet ? undefined : "_self"}
                className="w-fit text-xs text-fg-3 underline-offset-2 hover:text-fg hover:underline"
              >
                See what they owe
              </a>
            )}
          </div>
        )}

        <Field label="Phone">
          <Input
            inputMode="tel"
            value={customer.phone}
            onChange={(e) => setCustomer((c) => ({ ...c, phone: e.target.value }))}
            placeholder="Optional"
          />
        </Field>
        <Field label="Order type">
          <Segmented
            value={orderType}
            onChange={setOrderType}
            options={[
              { value: "pickup", label: "Pickup" },
              {
                value: "delivery",
                label: freeDelivery ? "Delivery · free" : `Delivery · +${formatCurrency(deliveryFee, currency)}`,
              },
            ]}
          />
        </Field>
        {orderType === "delivery" && (
          <Field label="Room" className="sm:col-span-2">
            <Input required value={customer.room} onChange={(e) => setCustomer((c) => ({ ...c, room: e.target.value }))} />
          </Field>
        )}
      </div>
    </section>
  );

  const productsSection = (
    <section className={cn(box, "flex flex-col gap-3")}>
      <div className="flex items-center justify-between">
        <h3 className={sectionTitle}>Items</h3>
        {lines.length > 0 && <span className="font-mono text-xs text-fg-3">{lines.reduce((s, l) => s + l.quantity, 0)} pcs</span>}
      </div>
      <div className="relative" ref={pickerRef}>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
        <input
          ref={queryRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setProductActive(0);
            setPickerOpen(true);
          }}
          onFocus={() => setPickerOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQuery("");
              setPickerOpen(false);
              return;
            }
            if (e.key === "ArrowDown" && !pickerOpen) {
              e.preventDefault();
              setPickerOpen(true);
              setProductActive(0);
              return;
            }
            if (!showResults) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setProductActive((i) => Math.min(i + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setProductActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const p = results[productActive];
              if (p && p.current_stock > 0) add(p);
            }
          }}
          placeholder="Add a product"
          className="h-10 w-full rounded-control border border-line-2 bg-surface-2 pl-9 pr-10 text-sm text-fg placeholder:text-fg-3 transition-[border-color,box-shadow] hover:border-white/20 focus:border-accent/60 focus:outline-none focus:ring-2 focus:ring-accent/20"
        />
        <button
          type="button"
          aria-label={pickerOpen ? "Hide product list" : "Show all in-stock products"}
          aria-expanded={pickerOpen}
          onClick={() => {
            setProductActive(0);
            setPickerOpen((o) => !o);
            queryRef.current?.focus();
          }}
          className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
        >
          <ChevronDown className={cn("size-4 transition-transform", pickerOpen && "rotate-180")} />
        </button>
        {showResults && (
          <div className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-card border border-line-2 bg-surface-2 p-1 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.75)]">
            {results.map((p, i) => (
              <button
                type="button"
                key={p.id}
                onClick={() => add(p)}
                onMouseEnter={() => setProductActive(i)}
                disabled={p.current_stock <= 0}
                className={cn(
                  "flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm text-fg transition-colors disabled:opacity-40",
                  i === productActive && "bg-surface-3"
                )}
              >
                <span className="relative block size-8 shrink-0 overflow-hidden rounded-md bg-surface-3">
                  {p.image_url ? (
                    <Image src={p.image_url} alt="" fill sizes="32px" unoptimized={!canOptimize(p.image_url)} style={imagePositionStyle(p.details)} />
                  ) : (
                    <Package className="m-auto size-4 h-full text-fg-3" />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="shrink-0 font-mono text-xs text-fg-3">
                  {formatCurrency(p.selling_price, currency)} · {p.current_stock}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {lines.length === 0 ? (
        <p className="rounded-card border border-dashed border-line-2 py-6 text-center text-[13px] text-fg-3">
          Search above, or open the list to pick from what&apos;s in stock
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
          {lines.map((l) => (
            <li key={l.product.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:flex-nowrap">
              <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                <p className="truncate text-sm text-fg">{l.product.name}</p>
                <label className="mt-1 flex items-center gap-1 text-xs text-fg-3">
                  <span>{currency}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={l.unitPrice}
                    onChange={(e) => setPrice(l.product.id, e.target.value)}
                    className="h-7 w-16 rounded-md border border-line bg-surface-2 px-1.5 font-mono text-xs text-fg focus:border-accent/60 focus:outline-none"
                    aria-label="Unit price"
                  />
                  <span>each · {l.product.current_stock} in stock</span>
                </label>
              </div>
              <div className="flex items-center rounded-control border border-line-2">
                <button type="button" onClick={() => setQty(l.product.id, -1)} aria-label="One less" className="grid size-8 place-items-center text-fg-2 hover:text-fg">
                  <Minus className="size-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={l.product.current_stock}
                  value={l.quantity}
                  onChange={(e) => setQtyValue(l.product.id, e.target.value)}
                  className="h-8 w-10 bg-transparent text-center font-mono text-sm text-fg focus:outline-none"
                  aria-label="Quantity"
                />
                <button type="button" onClick={() => setQty(l.product.id, 1)} aria-label="One more" className="grid size-8 place-items-center text-fg-2 hover:text-fg">
                  <Plus className="size-3.5" />
                </button>
              </div>
              <Amount value={l.unitPrice * l.quantity} currency={currency} className="ml-auto w-20 text-right text-sm text-fg" />
              <button
                type="button"
                onClick={() => setLines((ls) => ls.filter((x) => x.product.id !== l.product.id))}
                aria-label={`Remove ${l.product.name}`}
                className="grid size-8 place-items-center rounded-md text-fg-3 transition-colors hover:bg-surface-3 hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const paymentSection = (
    <section className={cn(box, "flex flex-col gap-4")}>
      <div className="flex items-center justify-between gap-3">
        <h3 className={sectionTitle}>{paymentPending ? "Paid now" : "Payment"}</h3>
        {!paymentPending && (
          <Segmented
            size="sm"
            value={hasCredit ? "credit" : hasUpi && !hasCash ? "upi" : hasCash && !hasUpi ? "cash" : ("" as "cash")}
            onChange={(m) => pickMethod(m)}
            options={[
              { value: "cash", label: "Cash" },
              { value: "upi", label: "UPI" },
              ...(matchedAccount && creditBalance > 0 ? [{ value: "credit" as const, label: "Wallet" }] : []),
            ]}
          />
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label={`Cash (${currency})`}>
          <Input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            value={cashIn}
            onChange={(e) => setCashIn(e.target.value)}
            placeholder={!paymentPending && (hasCash || (!hasUpi && !hasCredit)) ? `${total}` : "0"}
          />
        </Field>
        <Field label={`UPI (${currency})`}>
          <Input type="number" inputMode="decimal" min="0" step="0.01" value={upiIn} onChange={(e) => setUpiIn(e.target.value)} placeholder="0" />
        </Field>
        <Field
          label={`Wallet (${currency})`}
          hint={matchedAccount ? (maxCredit > 0 ? `Up to ${formatCurrency(maxCredit, currency)}` : "No credit") : "Pick a saved customer"}
          className="col-span-2 sm:col-span-1"
        >
          <Input
            type="number"
            inputMode="decimal"
            min="0"
            max={creditBalance > 0 ? creditBalance : undefined}
            step="0.01"
            value={creditIn}
            onChange={(e) => setCreditIn(e.target.value)}
            placeholder="0"
            disabled={!matchedAccount || creditBalance <= 0}
          />
        </Field>
      </div>

      {paymentPending ? (
        <p className="font-mono text-xs text-fg-3">
          {[hasCash && `cash ${formatCurrency(cashNum, currency)}`, hasUpi && `UPI ${formatCurrency(upiNum, currency)}`, hasCredit && `wallet ${formatCurrency(creditNum, currency)}`]
            .filter(Boolean)
            .join(" + ") || "Nothing"}{" "}
          paid now ·{" "}
          {leftToCollect > 0 ? (
            <span className="text-warn">{formatCurrency(leftToCollect, currency)} left to collect</span>
          ) : (
            <span className="text-ok">paid in full</span>
          )}
        </p>
      ) : (hasCash || hasUpi || hasCredit) && (
        <p className="font-mono text-xs text-fg-3">
          {[hasCash && `cash ${formatCurrency(cashNum, currency)}`, hasUpi && `UPI ${formatCurrency(upiNum, currency)}`, hasCredit && `wallet ${formatCurrency(creditNum, currency)}`]
            .filter(Boolean)
            .join(" + ")}{" "}
          = <span className={totalCollected < total ? "text-warn" : "text-fg"}>{formatCurrency(totalCollected, currency)}</span>
          {totalCollected < total && <span className="text-warn"> · {formatCurrency(total - totalCollected, currency)} short</span>}
          {overpay > 0 && <span className="text-ok"> · {formatCurrency(overpay, currency)} to wallet</span>}
        </p>
      )}

      <label className="flex cursor-pointer items-start gap-3 rounded-card border border-line px-3 py-2.5">
        <input
          type="checkbox"
          checked={paymentPending}
          onChange={(e) => togglePayLater(e.target.checked)}
          className="mt-0.5 size-4 accent-[#f5c518]"
        />
        <span className="text-sm text-fg">
          Pay later
          <span className="mt-0.5 block text-xs text-fg-3">
            {paymentPending
              ? "Enter above what's paid now by cash, UPI or wallet. The rest shows under To collect until marked paid"
              : "Hand over the goods now and collect later. It shows under To collect until marked paid"}
          </span>
        </span>
      </label>

      <Field label="Note">
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={1} className="min-h-9" placeholder="Optional" />
      </Field>
    </section>
  );

  const totals = (
    <div className={cn("flex flex-col gap-3", sheet ? "" : "lg:sticky lg:top-20")}>
      <Receipt className={box}>
        <Leader label="Subtotal" value={<Amount value={subtotal} currency={currency} />} />
        {orderType === "delivery" && (
          <Leader
            label={freeDelivery ? "Delivery · free" : "Delivery"}
            value={<Amount value={fee} currency={currency} />}
            tone={freeDelivery ? "ok" : undefined}
          />
        )}
        <ReceiptRule />
        <Leader strong label="Total" value={<Amount value={total} currency={currency} className="text-base" />} />
      </Receipt>
      <Button type="submit" size="lg" loading={saving} disabled={!creditUsable || lines.length === 0} className="w-full">
        {lines.length === 0 ? "Add items to continue" : `Complete order · ${formatCurrency(total, currency)}`}
      </Button>
      {!draftEmpty && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmReset(true)} disabled={saving} className="self-center">
          Start over
        </Button>
      )}
    </div>
  );

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        // Enter must never book a sale. Implicit submission from any of the
        // dozen fields produced duplicate orders seconds apart; only the
        // Complete button submits.
        if (e.key !== "Enter") return;
        const el = e.target as HTMLElement;
        if (el.tagName === "TEXTAREA") return;
        if (el.tagName === "BUTTON" && (el as HTMLButtonElement).type === "submit") return;
        e.preventDefault();
      }}
      className={sheet ? "flex flex-col gap-4" : "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]"}
    >
      {sheet ? (
        <>
          {customerSection}
          {productsSection}
          {paymentSection}
          <div className="sticky -bottom-4 -mx-4 border-t sm:-bottom-5 border-line bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-fg-3">{lines.length} item{lines.length === 1 ? "" : "s"}{orderType === "delivery" ? ` · delivery ${formatCurrency(fee, currency)}` : ""}</p>
                <Amount value={total} currency={currency} className="text-lg text-fg" />
              </div>
              {!draftEmpty && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmReset(true)} disabled={saving}>
                  Start over
                </Button>
              )}
              <Button type="submit" size="lg" loading={saving} disabled={!creditUsable || lines.length === 0}>
                Complete order
              </Button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-col gap-4">
            {customerSection}
            {productsSection}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {paymentSection}
            {totals}
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmReset}
        title="Start a new order?"
        description="This clears the customer, items and payment you've entered so far."
        confirmLabel="Clear form"
        cancelLabel="Keep editing"
        destructive
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          resetForm();
        }}
      />

      <ConfirmDialog
        open={!!duplicate}
        title="This order was already entered"
        description={
          duplicate
            ? `${duplicate.order_number} booked the same items for ${customer.name.trim()} at ${formatTime(duplicate.created_at)}. Saving again charges the customer twice and takes the stock twice. Only continue if this really is a second sale.`
            : ""
        }
        confirmLabel="Yes, it's a second sale"
        cancelLabel="Cancel"
        loading={saving}
        onCancel={() => {
          setDuplicate(null);
          pending.current = null;
        }}
        onConfirm={() => {
          const payload = pending.current;
          setDuplicate(null);
          if (payload) send(payload, true);
        }}
      />
    </form>
  );
}

/** Exactly what the create action accepts, so a flagged attempt can be re-sent. */
type OrderPayload = Parameters<typeof createManualOrderAction>[0];
