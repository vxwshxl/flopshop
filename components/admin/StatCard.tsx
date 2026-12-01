/**
 * Compatibility exports. New screens import from `@/components/admin/kit`
 * directly; these keep older call sites rendering in the same system.
 */
import { Panel, Stat, PageHeader as KitPageHeader } from "@/components/admin/kit";

export function StatCard({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: string | number;
  /** Ignored — stats are numbers, not icons. */
  icon?: React.ReactNode;
  hint?: string;
  className?: string;
}) {
  return <Stat label={label} value={value} hint={hint} className={className} />;
}

export function AdminCard({
  title,
  children,
  className,
  action,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  return (
    <Panel title={title} actions={action} className={className}>
      {children}
    </Panel>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string | React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  mobileJustifyBetween?: boolean;
}) {
  return <KitPageHeader title={title} description={subtitle} actions={action} />;
}
