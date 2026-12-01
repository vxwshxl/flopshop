/** Dashboard date-range options — shared between server (page.tsx) and client (DashboardRangeSelect).
 *  `season` counts from the current season's start and is offered only once a season exists. */
export const DASHBOARD_RANGES = {
  today: { label: "Today", days: 1, offsetDays: 0 },
  yesterday: { label: "Yesterday", days: 1, offsetDays: 1 },
  week: { label: "Last 7 days", days: 7, offsetDays: 0 },
  month: { label: "Last 30 days", days: 30, offsetDays: 0 },
  season: { label: "This season", days: 0, offsetDays: 0 },
  "6month": { label: "Last 6 months", days: 182, offsetDays: 0 },
  year: { label: "Last 12 months", days: 365, offsetDays: 0 },
  all: { label: "All time", days: 36500, offsetDays: 0 },
} as const;

export type DashboardRange = keyof typeof DASHBOARD_RANGES;
