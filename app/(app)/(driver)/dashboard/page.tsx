import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { CalendarDays, ChevronDown, Plus, Users } from "lucide-react";
import { format } from "date-fns";
import { requireUser } from "@/lib/auth/session";
import { formatRideDate, formatTime, formatWeekRange, greetingFor, isIsoDate, israelHour, israelNow, israelToday, rideWeekOf } from "@/lib/utils/dates";
import { getDriverDay } from "@/lib/driver/data";
import { firstNameOf } from "@/lib/utils/format";
import { DashboardDatePicker } from "@/components/driver/DashboardDatePicker";
import { DriverRideCard } from "@/components/driver/DriverRideCard";
import { FoldAll } from "@/components/ui/FoldAll";
import { StatCard } from "@/components/ui/StatCard";
import { iconProps } from "@/components/ui/icon";

export const metadata: Metadata = { title: "הנסיעות שלי השבוע" };

// Driver weekly dashboard (SRS §5.2): the rides of the week (Sunday–Saturday) that holds the chosen date.
// Days without rides are left out, so Saturday shows only when a ride falls on it.
export default function DriverDashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <main className="page-content">
      <Suspense fallback={<div className="welcome dashboard-welcome"><div><p>&nbsp;</p><h1>הנסיעות שלך</h1></div></div>}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/dashboard">, "searchParams">) {
  const user = await requireUser();
  const query = await searchParams;
  const [today, hour, now] = await Promise.all([israelToday(), israelHour(), israelNow()]);
  const nowTime = format(now, "HH:mm");
  const date = isIsoDate(query.date) ? query.date : today;
  const week = rideWeekOf(date);
  const days = await Promise.all(week.map(async (day) => ({ day, rides: (await getDriverDay(day)).rides })));

  const active = days.flatMap((d) => d.rides).filter((r) => !r.cancelled);
  const booked = active.reduce((sum, r) => sum + r.booked, 0);
  const rideDays = days.filter((d) => d.rides.length > 0);
  // Only today's rides start expanded; in a week without rides today, the chosen date (or the first ride day) opens instead.
  const openDay = [today, date].find((d) => rideDays.some((r) => r.day === d)) ?? rideDays[0]?.day;
  // A ride has left once its departure time on that date has passed.
  // A day is marked once every ride still on for it has left: every past day with rides, and today once its last ride has gone.
  const rideDeparted = (day: string, ride: { out_time: string }) =>
    day < today || (day === today && formatTime(ride.out_time) <= nowTime);
  const departed = (day: string, rides: (typeof days)[number]["rides"]) => {
    const active = rides.filter((r) => !r.cancelled);
    return active.length > 0 && active.every((r) => rideDeparted(day, r));
  };
  const actions = (
    <div className="dashboard-actions">
      <DashboardDatePicker value={date} display={formatWeekRange(week)} today={today} week={week} />
      <Link className="btn btn-primary" href="/routes/new"><Plus {...iconProps} size={20} /> הוספת מסלול</Link>
    </div>
  );

  return (
    <>
      <div className="welcome dashboard-welcome">
        <div>
          <p>{greetingFor(hour)}, {firstNameOf(user.fullName)}</p>
          <h1>{week.includes(today) ? "הנסיעות שלך השבוע" : `הנסיעות שלך לשבוע ${formatWeekRange(week)}`}</h1>
        </div>
      </div>

      <div className="stats-grid">
        <StatCard icon={<Users {...iconProps} size={20} />} value={booked} label="נוסעות רשומות לשבוע הקרוב" tone="peach" />
        <StatCard icon={<CalendarDays {...iconProps} size={20} />} value={active.length} label="נסיעות השבוע" tone="blue" />
      </div>

      {rideDays.length === 0 ? (
        <>
          <div className="week-days-actions">{actions}</div>
          <section className="panel empty-state">
            <strong>אין לך נסיעות בשבוע הזה</strong>
            <span>הגדירי מסלול כדי שנוסעות יוכלו להירשם.</span>
          </section>
        </>
      ) : (
        <FoldAll className="week-days-actions" actions={actions}>{rideDays.map(({ day, rides }) => (
          <details className="week-day" key={day} open={day === openDay}>
            <summary className={`week-day-head ${day === today ? "today" : ""}`}>
              <ChevronDown {...iconProps} size={20} className="week-day-chevron" />
              {formatRideDate(day)}{day === today && <span>היום</span>}
              {departed(day, rides) && <span className="departed">שעת היציאה עברה</span>}
            </summary>
            <div className="today-list">
              {rides.map((ride, i) => (
                <DriverRideCard
                  key={ride.route_id}
                  ride={ride}
                  date={day}
                  departed={rideDeparted(day, ride)}
                  open={day === openDay && i === 0}
                  // Its other leg's passengers that day, for the cancel pop-up's warning.
                  partnerBooked={rides.find((r) => r.route_id === ride.partner_route_id)?.passengers.length ?? 0}
                />
              ))}
            </div>
          </details>
        ))}</FoldAll>
      )}
    </>
  );
}
