import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin/Sidebar";
import { AdminRealtime } from "@/components/admin/AdminRealtime";
import { getAuthUser, getCurrentProfile, getSettings, toNavUser } from "@/lib/supabase/queries";
import { SettingsProvider } from "@/lib/hooks/useSettings";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") redirect("/");

  const [settings, navUser] = await Promise.all([getSettings(), getAuthUser().then(toNavUser)]);

  return (
    <SettingsProvider initial={settings}>
      <AdminRealtime />
      <AdminShell shopName={settings.shop_name} user={navUser}>
        {children}
      </AdminShell>
    </SettingsProvider>
  );
}
