import { format, parseISO } from "date-fns";
import type { WeeklyStats } from "@/lib/admin/data";
import { CollapsiblePanel } from "@/components/ui/CollapsiblePanel";
import { formatShortRideDate } from "@/lib/utils/dates";

const COLUMNS: { key: Exclude<keyof WeeklyStats, "period" | "first_day" | "last_day">; title: string }[] = [
  { key: "new_users", title: "משתמשות חדשות" },
  { key: "non_driver_visitors", title: "נוסעות שהן לא נהגות" },
  { key: "visitors", title: "כל מי שנכנסה לאתר" },
  { key: "passengers", title: "נוסעות שנסעו עם נהגת" },
];

// Newest first: this week day by day, marked in lime, and its total so far;
// then each whole week before it, Sunday to Saturday; then the total for the
// whole time. Render only for admins (the caller checks with requireAdmin).
export function WeeklyStatsSection({ weeks }: { weeks: WeeklyStats[] }) {
  const days = weeks.filter((w) => w.period === "day").reverse();
  const thisWeek = weeks.find((w) => w.period === "this_week");
  const pastWeeks = weeks.filter((w) => w.period === "week").reverse();
  const total = weeks.find((w) => w.period === "total");
  return (
    <CollapsiblePanel title="פעילות שבועית" subtitle="משתמשות שהצטרפו, נכנסו ונסעו בכל שבוע (א׳–ש׳), והשבוע יום אחר יום">
      <div className="weekly-table">
        <table>
          <thead>
            <tr><th>שבוע / יום</th>{COLUMNS.map((c) => <th key={c.key}>{c.title}</th>)}</tr>
          </thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={d.first_day} className="is-day">
                <td>{i === 0 && <strong>היום </strong>}{formatShortRideDate(d.first_day)}</td>
                <Counts row={d} />
              </tr>
            ))}
            {thisWeek && (
              <tr className="is-this-week">
                <th scope="row">סה״כ השבוע <span>{weekLabel(thisWeek)}</span></th>
                <Counts row={thisWeek} />
              </tr>
            )}
            {pastWeeks.map((w) => (
              <tr key={w.first_day}>
                <td>{weekLabel(w)}</td>
                <Counts row={w} />
              </tr>
            ))}
          </tbody>
          {total && (
            <tfoot>
              <tr><th scope="row">סה״כ</th><Counts row={total} /></tr>
            </tfoot>
          )}
        </table>
        <p className="weekly-note">
          בכל שורה, ובסה״כ, כל משתמשת נספרת פעם אחת לכל יום, נוסעות נספרות לכל נסיעה (הלוך וחזור פעמיים).
        </p>
      </div>
    </CollapsiblePanel>
  );
}

function Counts({ row }: { row: WeeklyStats }) {
  return COLUMNS.map((c) => <td key={c.key}>{row[c.key]}</td>);
}

// "1.11–7.11"; a week of one day so far is just that day.
function weekLabel({ first_day, last_day }: WeeklyStats) {
  const first = format(parseISO(first_day), "d.M");
  return first_day === last_day ? first : `${first}–${format(parseISO(last_day), "d.M")}`;
}
