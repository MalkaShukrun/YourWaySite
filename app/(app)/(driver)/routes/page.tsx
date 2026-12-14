import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeftRight, CalendarDays, Clock, Copy, Pencil, Plus, Repeat, Users } from "lucide-react";
import { format } from "date-fns";
import { requireUser } from "@/lib/auth/session";
import { formatRideDate, formatTime, israelNow, whenAndDeparture } from "@/lib/utils/dates";
import { formatPrice, routeKindLabel, weekdaysLabel } from "@/lib/utils/format";
import { getMyRoutes, getUpcomingBookingCounts, isPastOneTimeRide, routeTab } from "@/lib/driver/data";
import { canLink, isCurrentRoute, legLabel, likelyPartner, otherLegLabel, partnerOf, withPartnersTogether } from "@/lib/driver/pairs";
import type { DriverRoute } from "@/lib/driver/types";
import { ArchiveRouteButton } from "@/components/driver/ArchiveRouteButton";
import { LinkRouteButton, UnlinkRouteButton, type LinkCandidate } from "@/components/driver/RoutePairActions";
import { Toast } from "@/components/ui/Toast";
import { iconProps } from "@/components/ui/icon";
import { GroupName } from "@/components/ui/PlaceName";

export const metadata: Metadata = { title: "המסלולים שלי" };

const SAVED: Record<string, string> = {
  "1": "המסלול נשמר ופורסם",
  edit: "השינויים נשמרו",
  pair: "הנסיעה ונסיעת החזור נשמרו ופורסמו",
  opposite: "הנסיעה בכיוון ההפוך נשמרה ופורסמה",
  linked: "הנסיעות קושרו",
  unlinked: "הקישור בוטל",
};

// Route management (SRS §5.1).
export default function DriverRoutesPage({ searchParams }: PageProps<"/routes">) {
  return (
    <main className="page-content">
      <div className="welcome">
        <div><p>הנסיעות שלך</p><h1>המסלולים שלי</h1></div>
        <Link className="btn btn-primary" href="/routes/new"><Plus {...iconProps} size={20} /> הוספת מסלול</Link>
      </div>
      <Suspense fallback={<div className="routes-grid" aria-busy="true" />}>
        <Routes searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// The days a route runs, as its card says them.
const whenOf = (route: DriverRoute) =>
  route.kind === "recurring"
    ? `${weekdaysLabel(route.weekdays)}${route.ride_date ? ` · החל מ${formatRideDate(route.ride_date)}` : ""}`
    : route.ride_date ? formatRideDate(route.ride_date) : "";

async function Routes({ searchParams }: Pick<PageProps<"/routes">, "searchParams">) {
  const user = await requireUser();
  const [routes, query, israel] = await Promise.all([getMyRoutes(user.id), searchParams, israelNow()]);
  const now = format(israel, "yyyy-MM-dd HH:mm");
  const tab = query.tab === "history" || query.tab === "cancelled" ? query.tab : "active";
  // Cancelled one-time rides have their own tab; the others whose date and departure time
  // have passed move to the history. Both show the latest ride first. Active routes keep
  // the newest created first, as getMyRoutes returns them. The two legs of a return
  // trip stay next to each other, the outbound first.
  const rows = routes.filter((r) => routeTab(r, now) === tab);
  if (tab !== "active") {
    rows.sort((a, b) => `${b.ride_date} ${b.out_time}`.localeCompare(`${a.ride_date} ${a.out_time}`));
  }
  const saved = typeof query.saved === "string" ? SAVED[query.saved] ?? "" : "";
  // Upcoming bookings, for the warning in the removal pop-up: only active routes can be removed.
  const booked = tab === "active" ? await getUpcomingBookingCounts(routes.filter((r) => routeTab(r, now) === "active"), now) : {};

  return (
    <>
      <div className="activity-tabs">
        <Link href="/routes" className={tab === "active" ? "active" : ""}>מסלולים פעילים</Link>
        <Link href="/routes?tab=history" className={tab === "history" ? "active" : ""}>היסטוריה</Link>
        <Link href="/routes?tab=cancelled" className={tab === "cancelled" ? "active" : ""}>מסלולים מבוטלים</Link>
      </div>
      {rows.length === 0 ? (
        <section className="panel empty-state">
          {tab === "history" ? (
            <strong>עדיין אין נסיעות בהיסטוריה</strong>
          ) : tab === "cancelled" ? (
            <strong>אין מסלולים מבוטלים</strong>
          ) : (
            <>
              <strong>אין לך מסלולים פעילים</strong>
              <span>הגדירי מסלול קבוע או נסיעה חד־פעמית, עם תחנות איסוף והורדה על המפה.</span>
            </>
          )}
        </section>
      ) : (
        <div className="routes-grid">
          {withPartnersTogether(rows).map((legs) => {
            const cards = legs.map((route) => (
              <RouteCard
                key={route.id}
                route={route}
                partner={partnerOf(route, routes)}
                candidates={routes.filter((other) => canLink(route, other, now)).map((other) => ({
                  id: other.id,
                  origin: other.origin,
                  destination: other.destination,
                  when: whenOf(other),
                  time: formatTime(other.out_time),
                }))}
                tab={tab}
                now={now}
                booked={booked}
              />
            ));
            // A pair takes a row of its own: the outbound, then its return beside it.
            return legs.length > 1 ? <div key={legs[0].id} className="route-pair-row">{cards}</div> : cards[0];
          })}
        </div>
      )}
      <Toast message={saved} />
    </>
  );
}

// A ride that took place or was cancelled is kept for the record: it can't be
// removed or given more stops. Every ride can be copied into a new one. A leg
// of a return trip says which it is and when its partner leaves; a standalone
// route can be given its other direction, or linked to one she already has
// (docs/RETURN-TRIP-SPEC.md §5.2).
function RouteCard({
  route,
  partner,
  candidates,
  tab,
  now,
  booked,
}: {
  route: DriverRoute;
  partner?: DriverRoute;
  candidates: LinkCandidate[];
  tab: "active" | "history" | "cancelled";
  now: string;
  booked: Record<string, number>; // upcoming bookings by route
}) {
  const copyLink = (
    <Link className="btn btn-secondary" href={`/routes/new?copy=${route.id}`}><Copy {...iconProps} size={18} /> שכפול נסיעה</Link>
  );
  const leg = partner && route.leg;
  // The route as the cancel pop-ups name it (docs/CANCELLATION-SPEC.md #6, #7).
  const routeItem = {
    title: <GroupName origin={route.origin} destination={route.destination} />,
    details: whenAndDeparture(whenOf(route), route.out_time),
  };
  // Among the details it has an icon like the other lines; in the "הלוך וחזור" box, the heading has it.
  const partnerLine = (withIcon: boolean) => leg && partner && (
    <p className="route-partner">
      {withIcon && <Repeat {...iconProps} size={19} />} נסיעת {otherLegLabel(leg)} ב־{formatTime(partner.out_time)}
    </p>
  );
  return (
    <article className="route-card">
      <div className="route-card-body">
        <div className="trip-top">
          <span className="trip-tags">
            <span className={`trip-type ${route.kind === "one_time" ? "special" : ""}`}>
              {routeKindLabel(route.kind)}
            </span>
            {leg && <span className="trip-type leg">{legLabel(leg)}</span>}
          </span>
        </div>
        <h2><GroupName origin={route.origin} destination={route.destination} /></h2>
        <p><CalendarDays {...iconProps} size={19} />{whenOf(route)}</p>
        <p>
          <Clock {...iconProps} size={19} /> יציאה ב־{formatTime(route.out_time)}
        </p>
        <p><Users {...iconProps} size={19} /> {route.seats} מקומות · {formatPrice(route.price)} לנוסעת</p>
        {tab !== "active" && partnerLine(true)}
        {tab === "active" ? (
          <>
            {/* The route itself */}
            <div className="route-actions">
              <Link className="btn btn-secondary" href={`/routes/${route.id}`}><Pencil {...iconProps} size={18} /> עריכת מסלול</Link>
              {copyLink}
            </div>
            {/* Its return trip */}
            <section className="route-return" aria-label="הלוך וחזור">
              <h3><Repeat {...iconProps} size={17} /> הלוך וחזור</h3>
              {partnerLine(false)}
              <div className="route-pair-actions">
                {route.pair_id ? (
                  <UnlinkRouteButton
                    routeId={route.id}
                    item={
                      leg && partner
                        ? {
                            title: routeItem.title,
                            details: (
                              <>
                                {routeItem.details} · נסיעת ה{otherLegLabel(leg)}:{" "}
                                <GroupName origin={partner.origin} destination={partner.destination} />, יציאה ב־{formatTime(partner.out_time)}
                              </>
                            ),
                          }
                        : routeItem
                    }
                  />
                ) : (
                  <>
                    {isCurrentRoute(route, now) && (
                      <Link className="btn btn-secondary" href={`/routes/new?opposite=${route.id}`}>
                        <ArrowLeftRight {...iconProps} size={18} /> הוספת נסיעה בכיוון ההפוך
                      </Link>
                    )}
                    <LinkRouteButton routeId={route.id} candidates={candidates} preselected={likelyPartner(route, candidates)?.id} />
                  </>
                )}
              </div>
            </section>
            {/* Removing it, apart from the rest */}
            <div className="route-remove">
              <ArchiveRouteButton
                routeId={route.id}
                item={routeItem}
                partnerLabel={leg && partner && !isPastOneTimeRide(partner, now) ? `נסיעת ה${otherLegLabel(leg)}` : undefined}
                booked={booked[route.id] ?? 0}
                partnerBooked={partner ? booked[partner.id] ?? 0 : 0}
              />
            </div>
          </>
        ) : (
          <div className="route-actions">{copyLink}</div>
        )}
      </div>
    </article>
  );
}
