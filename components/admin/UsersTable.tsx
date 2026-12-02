"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Wallet as WalletIcon } from "lucide-react";
import toast from "react-hot-toast";
import { Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { setUserRoleAction, toggleUserActiveAction } from "@/app/admin/users/actions";
import { formatDate } from "@/lib/utils/formatters";
import { byText, byDate } from "@/lib/hooks/useTableControls";
import { usePersistentState } from "@/lib/hooks/usePersistentState";
import { DataTable, Segmented, type Column } from "@/components/admin/DataTable";
import { Amount } from "@/components/admin/kit";
import { Button } from "@/components/ui/button";
import { WalletPanel } from "@/components/admin/WalletPanel";
import type { Profile, Role } from "@/lib/types";

const ROLES: Role[] = ["user", "delivery", "admin", "banned"];

export function UsersTable({
  users,
  orderCounts,
  balances = {},
}: {
  users: Profile[];
  orderCounts: Record<string, number>;
  /** Store-credit balance per profile id — drives the Credit column. */
  balances?: Record<string, number>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  // User whose store-credit wallet is open for adjustment.
  const [creditUser, setCreditUser] = useState<Profile | null>(null);
  // Store-credit filter: all / credit (balance > 0) / debt (< 0) / settled (= 0).
  const [balanceFilter, setBalanceFilter] = usePersistentState<"all" | "credit" | "debt" | "settled">(
    "admin:users:balance",
    "all"
  );

  const [roleFilter, setRoleFilter] = usePersistentState<"all" | Role>("admin:users:role", "all");
  const byBalance =
    balanceFilter === "all"
      ? users
      : users.filter((u) => {
          const bal = balances[u.id] ?? 0;
          if (balanceFilter === "credit") return bal > 0;
          if (balanceFilter === "debt") return bal < 0;
          return bal === 0; // settled
        });

  async function changeRole(u: Profile, role: Role) {
    setBusy(u.id);
    const res = await setUserRoleAction(u.id, role);
    setBusy(null);
    if (!res.ok) return toast.error(res.error ?? "Couldn't change the role");
    toast.success(`${u.full_name ?? "User"} is now ${role}`);
    router.refresh();
  }

  async function toggleActive(u: Profile) {
    setBusy(u.id);
    const res = await toggleUserActiveAction(u.id, u.is_active ?? false);
    setBusy(null);
    if (!res.ok) return toast.error(res.error ?? "Couldn't update the account");
    toast.success(u.is_active ? `${u.full_name ?? "User"} deactivated` : `${u.full_name ?? "User"} activated`);
    router.refresh();
  }

  const roleCounts = Object.fromEntries(ROLES.map((r) => [r, users.filter((u) => u.role === r).length])) as Record<Role, number>;
  const shown = roleFilter === "all" ? byBalance : byBalance.filter((u) => u.role === roleFilter);

  const columns: Column<Profile>[] = [
    {
      key: "name",
      header: "Name",
      sort: byText((u) => u.full_name ?? u.email),
      mobile: "title",
      cell: (u) => (
        <div className="min-w-0">
          <p className={`truncate ${u.is_active ? "text-fg" : "text-fg-3"}`}>{u.full_name ?? "No name"}</p>
          <p className="truncate text-xs text-fg-3">{u.email}</p>
        </div>
      ),
    },
    {
      key: "room",
      header: "Room",
      hideBelow: "lg",
      mobile: "meta",
      cell: (u) => <span className="text-fg-2">{[u.hostel_block, u.room_number && `Rm ${u.room_number}`].filter(Boolean).join(", ") || "—"}</span>,
    },
    {
      key: "orders",
      header: "Orders",
      align: "right",
      sort: (a, b) => (orderCounts[a.id] ?? 0) - (orderCounts[b.id] ?? 0),
      defaultDir: "desc",
      mobile: "meta",
      mobileLabel: "Orders",
      cell: (u) => <span className="font-mono text-fg-2">{orderCounts[u.id] ?? 0}</span>,
    },
    {
      key: "wallet",
      header: "Wallet",
      align: "right",
      sort: (a, b) => (balances[a.id] ?? 0) - (balances[b.id] ?? 0),
      defaultDir: "desc",
      mobile: "value",
      cell: (u) =>
        balances[u.id] ? (
          <Amount value={balances[u.id]} currency="₹" className={balances[u.id] < 0 ? "text-warn" : "text-ok"} />
        ) : (
          <span className="text-fg-3">—</span>
        ),
    },
    {
      key: "role",
      header: "Role",
      interactive: true,
      mobile: "actions",
      cell: (u) => (
        <Select value={u.role} disabled={busy === u.id} onChange={(e) => changeRole(u, e.target.value as Role)} className="w-32">
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r[0].toUpperCase() + r.slice(1)}
            </option>
          ))}
        </Select>
      ),
    },
    {
      key: "joined",
      header: "Joined",
      sort: byDate((u) => u.created_at),
      defaultDir: "desc",
      hideBelow: "xl",
      mobile: false,
      cell: (u) => <span className="whitespace-nowrap text-fg-3">{formatDate(u.created_at)}</span>,
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      interactive: true,
      mobile: "actions",
      className: "w-[1%] whitespace-nowrap",
      cell: (u) => (
        <span className="flex w-full items-center gap-1 md:inline-flex md:w-auto">
          <Button size="sm" variant="outline" onClick={() => toggleActive(u)} disabled={busy === u.id} className="flex-1 md:flex-none">
            {u.is_active ? "Deactivate" : "Activate"}
          </Button>
          <Button size="icon-sm" variant="ghost" title="Wallet" aria-label={`Wallet for ${u.full_name ?? "user"}`} onClick={() => setCreditUser(u)}>
            <WalletIcon />
          </Button>
        </span>
      ),
    },
  ];

  return (
    <>
      <DataTable
        rows={shown}
        columns={columns}
        rowKey={(u) => u.id}
        rowHref={(u) => `/admin/users/${u.id}`}
        persistKey="admin:users"
        initialSort="joined"
        initialDir="desc"
        fill
        search={{ fields: (u) => [u.full_name, u.email, u.room_number, u.phone], placeholder: "Name, email or room" }}
        filters={
          <>
            <Segmented
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: "all", label: "Everyone", count: users.length },
                ...ROLES.filter((r) => roleCounts[r] > 0).map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1), count: roleCounts[r] })),
              ]}
            />
            <Select value={balanceFilter} onChange={(e) => setBalanceFilter(e.target.value as typeof balanceFilter)} className="w-36">
              <option value="all">Any wallet</option>
              <option value="credit">Has credit</option>
              <option value="debt">Owes</option>
              <option value="settled">Empty</option>
            </Select>
          </>
        }
        rowClassName={(u) => (u.role === "banned" ? "opacity-60" : undefined)}
      />
      <Modal
        open={!!creditUser}
        onClose={() => setCreditUser(null)}
        title={creditUser ? `Wallet · ${creditUser.full_name ?? creditUser.email}` : "Wallet"}
      >
        {creditUser && <WalletPanel owner={{ profileId: creditUser.id }} initialBalance={balances[creditUser.id] ?? 0} currency="₹" />}
      </Modal>
    </>
  );
}
