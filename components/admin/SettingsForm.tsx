"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { createClient } from "@/lib/supabase/client";
import { sendTestNotificationAction } from "@/app/admin/settings/actions";
import { Panel, Field as FieldBox, Leader, Receipt, Amount } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import type { SettingsMap } from "@/lib/types";

export function SettingsForm({ settings }: { settings: SettingsMap }) {
  const router = useRouter();
  const [form, setForm] = useState<SettingsMap>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  async function sendTest() {
    setTesting(true);
    const res = await sendTestNotificationAction();
    setTesting(false);
    if (!res.ok) return toast.error(res.error ?? "Couldn't send the test alert");
    toast.success("Test alert sent. Check your device");
  }

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const deliveryFee = Number(form.delivery_fee ?? 0);
  const deliveryShare = Number(form.delivery_person_share ?? 0);
  const adminShare = Math.max(deliveryFee - deliveryShare, 0);

  // Free-delivery promo (0 = off, blank date = no end).
  const promoMin = Number(form.free_delivery_min ?? 0);
  const promoUntil = (form.free_delivery_until ?? "").trim();

  // Which order types customers may pick in the cart.
  const enabledTypes = new Set((form.order_types_enabled ?? "pickup,delivery").split(",").filter(Boolean));
  function toggleType(type: "pickup" | "delivery") {
    const next = new Set(enabledTypes);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    // Never allow zero enabled types — keep at least the one just toggled off's pair.
    if (next.size === 0) {
      toast.error("Keep at least one order type on");
      return;
    }
    setForm((f) => ({ ...f, order_types_enabled: ["pickup", "delivery"].filter((t) => next.has(t)).join(",") }));
  }

  async function save() {
    setSaving(true);
    const supabase = createClient();
    const next: SettingsMap = { ...form, admin_delivery_share: String(adminShare) };

    const keys = [
      "shop_name",
      "shop_tagline",
      "shop_email",
      "shop_phone",
      "shop_address",
      "currency_symbol",
      "delivery_fee",
      "delivery_person_share",
      "admin_delivery_share",
      "min_order_for_delivery",
      "shop_is_open",
      "order_types_enabled",
      "free_delivery_min",
      "free_delivery_until",
    ];

    for (const key of keys) {
      const value = next[key] ?? "";
      // Upsert, not update: a key introduced after the shop's DB was seeded has
      // no row yet, and a plain update would silently save nothing.
      const { error } = await supabase
        .from("settings")
        .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) {
        setSaving(false);
        return toast.error(`Failed to save ${key}: ${error.message}`);
      }
    }
    setSaving(false);
    toast.success("Settings saved");
    router.refresh();
  }

  const cur = form.currency_symbol ?? "₹";

  return (
    <div className="flex flex-col gap-5">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Shop" description="Shown to customers on the store, checkout and invoices">
          <div className="flex flex-col gap-4">
            <Text label="Name" value={form.shop_name ?? ""} onChange={set("shop_name")} />
            <Text label="Tagline" value={form.shop_tagline ?? ""} onChange={set("shop_tagline")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Text label="Email" type="email" value={form.shop_email ?? ""} onChange={set("shop_email")} />
              <Text label="Phone" type="tel" value={form.shop_phone ?? ""} onChange={set("shop_phone")} />
            </div>
            <Text
              label="Pickup address"
              value={form.shop_address ?? ""}
              onChange={set("shop_address")}
              hint="Shown as the pickup point at checkout and on the order page"
            />
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="Delivery pricing">
            <div className="grid grid-cols-2 gap-4">
              <Text label={`Delivery fee (${cur})`} type="number" value={form.delivery_fee ?? "0"} onChange={set("delivery_fee")} />
              <Text label={`Partner's share (${cur})`} type="number" value={form.delivery_person_share ?? "0"} onChange={set("delivery_person_share")} />
              <Text label={`Minimum order (${cur})`} type="number" value={form.min_order_for_delivery ?? "0"} onChange={set("min_order_for_delivery")} />
              <Text label="Currency symbol" value={form.currency_symbol ?? ""} onChange={set("currency_symbol")} />
            </div>
            <Receipt className="mt-4">
              <Leader label="Customer pays" value={<Amount value={deliveryFee} currency={cur} />} />
              <Leader label="Delivery partner gets" value={<Amount value={deliveryShare} currency={cur} />} />
              <Leader strong label="Shop keeps" value={<Amount value={adminShare} currency={cur} />} />
            </Receipt>
          </Panel>

          <Panel title="Free delivery" description={promoMin > 0 ? (promoUntil ? `Running until ${promoUntil}` : "Running, no end date") : "Off"}>
            <div className="grid grid-cols-2 gap-4">
              <Text label={`Free over (${cur})`} type="number" value={form.free_delivery_min ?? "0"} onChange={set("free_delivery_min")} hint="0 turns it off" />
              <FieldBox label="Last day" hint="Clear for no end date">
                <DatePicker value={form.free_delivery_until ?? ""} onChange={(v) => setForm((f) => ({ ...f, free_delivery_until: v }))} />
              </FieldBox>
            </div>
            {promoMin > 0 && (
              <p className="mt-3 text-xs text-fg-3">
                The partner is still paid {cur}
                {deliveryShare} on free deliveries; it comes out of the shop&apos;s profit on that order
              </p>
            )}
          </Panel>
        </div>
      </div>

      <Panel title="Storefront">
        <div className="grid gap-5 md:grid-cols-3">
          <FieldBox label="Order types customers can pick" hint="Only these show in the cart">
            <div className="flex gap-2">
              {(["pickup", "delivery"] as const).map((t) => (
                <label
                  key={t}
                  className="flex h-9 flex-1 cursor-pointer items-center gap-2 rounded-control border border-line-2 px-3 text-sm capitalize text-fg transition-colors hover:bg-surface-2"
                >
                  <input type="checkbox" checked={enabledTypes.has(t)} onChange={() => toggleType(t)} className="size-4 accent-[#f5c518]" />
                  {t}
                </label>
              ))}
            </div>
          </FieldBox>
          <FieldBox label="Timezone" hint="All dates and times use India Standard Time">
            <Input value="Asia/Kolkata (IST)" disabled readOnly />
          </FieldBox>
          <FieldBox label="Order alerts" hint="Turn alerts on with the bell in the top bar first">
            <Button type="button" variant="outline" onClick={sendTest} loading={testing}>
              Send a test alert
            </Button>
          </FieldBox>
        </div>
      </Panel>

      <div className="sticky bottom-3 z-10 flex justify-end">
        <Button onClick={save} loading={saving} size="lg" className="shadow-[0_12px_32px_-12px_rgba(0,0,0,0.8)]">
          Save settings
        </Button>
      </div>
    </div>
  );
}

function Text({
  label,
  value,
  onChange,
  type = "text",
  hint,
}: {
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  type?: string;
  hint?: string;
}) {
  return (
    <FieldBox label={label} hint={hint}>
      <Input type={type} value={value} onChange={onChange} inputMode={type === "number" ? "decimal" : undefined} />
    </FieldBox>
  );
}
