// Return trips (supabase/migrations/0055_return_trips.sql): an outbound and a
// return route of the same driver, linked as a pair. Rules shared by the
// driver's screens — safe to import from Client Components.
import type { DriverRoute } from "@/lib/driver/types";
import type { Leg, RideGroup } from "@/lib/rides/types";
import { formatTime } from "@/lib/utils/dates";
import { splitPlace } from "@/lib/utils/format";

// "הלוך" / "חזור".
export function legLabel(leg: Leg) {
  return leg === "out" ? "הלוך" : "חזור";
}

// The other leg's name: the outbound's partner is the return.
export function otherLegLabel(leg: Leg) {
  return legLabel(leg === "out" ? "return" : "out");
}

type Paired = Pick<DriverRoute, "id" | "pair_id">;

// The other leg of a route's pair, among her routes.
export function partnerOf<T extends Paired>(route: Paired, routes: T[]): T | undefined {
  return route.pair_id ? routes.find((r) => r.pair_id === route.pair_id && r.id !== route.id) : undefined;
}

// Keeps the order, but the two legs of a pair together, outbound first, where
// the first of them was — whatever their places. Each entry is a pair, or a
// route on its own, so the page can show a pair side by side.
export function withPartnersTogether<T extends Paired & Pick<DriverRoute, "leg">>(routes: T[]): T[][] {
  const placed = new Set<string>();
  const result: T[][] = [];
  for (const route of routes) {
    if (placed.has(route.id)) continue;
    const partner = partnerOf(route, routes);
    const legs = partner ? (route.leg === "out" ? [route, partner] : [partner, route]) : [route];
    for (const leg of legs) placed.add(leg.id);
    result.push(legs);
  }
  return result;
}

type Schedule = Pick<DriverRoute, "kind" | "ride_date" | "out_time" | "ride_cancelled">;

// A route a pair can still be made with: recurring, or a one-time ride that
// hasn't departed and wasn't cancelled for its date. `now` is "YYYY-MM-DD HH:mm"
// in Israel. As route_is_current in the database.
export function isCurrentRoute(route: Schedule, now: string) {
  if (route.kind === "recurring") return true;
  return !route.ride_cancelled && !!route.ride_date && `${route.ride_date} ${formatTime(route.out_time)}` > now;
}

type Linkable = Paired & Schedule & Pick<DriverRoute, "group_id" | "weekdays">;

// Two of her standalone routes that can be linked (§5.5a): different groups,
// the same kind, a weekday in common (recurring) or the same date (one-time),
// and different times. As routes_can_link in the database, which decides.
export function canLink(a: Linkable, b: Linkable, now: string) {
  return (
    a.id !== b.id &&
    !a.pair_id &&
    !b.pair_id &&
    isCurrentRoute(a, now) &&
    isCurrentRoute(b, now) &&
    a.group_id !== b.group_id &&
    a.kind === b.kind &&
    formatTime(a.out_time) !== formatTime(b.out_time) &&
    (a.kind === "recurring" ? a.weekdays.some((d) => b.weekdays.includes(d)) : a.ride_date === b.ride_date)
  );
}

type Places = Pick<RideGroup, "origin" | "destination">;

// The group going the other way, among the visible `groups` (§5.1). `from` is
// the route's own places, so a route whose group was hidden still gets one.
// Origin and destination swapped exactly; otherwise between the same two
// cities the other way, the one sharing more of its neighborhoods — and none
// when two are equally close, rather than a guess.
export function reverseGroupOf<T extends Places>(groups: T[], from: Places | undefined): T | undefined {
  if (!from) return undefined;
  const exact = groups.find((g) => g.origin === from.destination && g.destination === from.origin);
  if (exact) return exact;
  const cityOf = (name: string) => splitPlace(name).city;
  const closeness = (g: T) => Number(g.origin === from.destination) + Number(g.destination === from.origin);
  const candidates = groups
    .filter((g) => cityOf(g.origin) === cityOf(from.destination) && cityOf(g.destination) === cityOf(from.origin))
    .sort((a, b) => closeness(b) - closeness(a));
  const [best, next] = candidates;
  return best && (!next || closeness(next) < closeness(best)) ? best : undefined;
}

// The route to preselect in "קישור לנסיעה קיימת" (§5.5a): the only one she can
// link, or the only one going the other way (as reverseGroupOf picks it). None
// when that leaves a choice — two routes in that direction, say.
export function likelyPartner<T extends Places & { id: string }>(from: Places, candidates: T[]): T | undefined {
  if (candidates.length === 1) return candidates[0];
  const key = (c: Places) => `${c.origin}|${c.destination}`;
  const places = [...new Map(candidates.map((c) => [key(c), c])).values()];
  const target = reverseGroupOf(places, from);
  const matches = target ? candidates.filter((c) => key(c) === key(target)) : [];
  return matches.length === 1 ? matches[0] : undefined;
}

type EditorStop ={ id: string; kind: "pickup" | "dropoff"; label: string; lat: number | null; lng: number | null };

// The return's stops from the outbound's, reversed (§5.1): her drop-offs
// become the pickups, last first, and her pickups the drop-offs, last first.
// Names and pins are copied; they are new stops of the new route.
export function reversedStops(stops: EditorStop[]): EditorStop[] {
  const copy = (s: EditorStop, kind: EditorStop["kind"]) => ({ id: "", kind, label: s.label, lat: s.lat, lng: s.lng });
  const pickups = stops.filter((s) => s.kind === "dropoff").reverse().map((s) => copy(s, "pickup"));
  const dropoffs = stops.filter((s) => s.kind === "pickup").reverse().map((s) => copy(s, "dropoff"));
  return [...pickups, ...dropoffs];
}
