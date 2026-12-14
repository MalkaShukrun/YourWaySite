// Ride search results — safe to import from Client Components.
import type { RideGroup, RideSummary } from "@/lib/rides/types";
import { splitPlace } from "@/lib/utils/format";
import { isUuid } from "@/lib/validation/patterns";

// The routes picked by id, from the URL's ?group= (repeated once per route).
// The filter bar picks places instead, but links with ?group= still work.
// Drops anything that isn't a group id and repeats; none = all routes.
export function groupIdsFrom(param: string | string[] | undefined): string[] | undefined {
  const ids = [...new Set([param ?? []].flat().filter(isUuid))];
  return ids.length ? ids : undefined;
}

// A pick in the "מאיפה" / "לאן" filters: a whole city ("city:בית שמש"), or
// one place by its id.
const CITY = "city:";
export const cityPick = (city: string) => `${CITY}${city}`;

// The places picked for one end of the ride, from the URL's ?origin= or
// ?destination= (repeated once per pick). Drops anything else and repeats;
// none = anywhere.
export function placePicksFrom(param: string | string[] | undefined): string[] | undefined {
  const isCity = (v: string) => v.startsWith(CITY) && v.length > CITY.length && v.length <= CITY.length + 40;
  const picks = [...new Set([param ?? []].flat().filter((v) => isCity(v) || isUuid(v)))];
  return picks.length ? picks : undefined;
}

// Whether one end of a group is among the picks: its city, or the place itself.
const covers = (picks: string[] | undefined, city: string, placeId: string) =>
  !picks || picks.some((p) => p === placeId || p === cityPick(city));

type Picks = { groupIds?: string[]; origins?: string[]; destinations?: string[] };

// The groups to search: going from a picked origin to a picked destination,
// and among the ?group= ones if any. undefined = all; [] = none matches.
export function searchedGroups(groups: RideGroup[], { groupIds, origins, destinations }: Picks): string[] | undefined {
  if (!origins && !destinations) return groupIds;
  return groups
    .filter((g) => !groupIds || groupIds.includes(g.id))
    .filter((g) => covers(origins, g.origin_city, g.origin_place_id) && covers(destinations, g.destination_city, g.destination_place_id))
    .map((g) => g.id);
}

export type PlaceOption = { value: string; label: string; nested?: string };

// The filters' options: every city the groups go from or to, each followed by
// its places, which show just the neighborhood under it. Both filters list all
// of them, so swapping keeps the picks.
export function placeOptions(groups: RideGroup[]): PlaceOption[] {
  const places = new Map<string, { city: string; name: string }>();
  for (const g of groups) {
    places.set(g.origin_place_id, { city: g.origin_city, name: g.origin });
    places.set(g.destination_place_id, { city: g.destination_city, name: g.destination });
  }
  const byName = (a: string, b: string) => a.localeCompare(b, "he");
  const sorted = [...places].sort(([, a], [, b]) => byName(a.city, b.city) || byName(a.name, b.name));
  const options: PlaceOption[] = [];
  let lastCity = "";
  for (const [id, { city, name }] of sorted) {
    if (city !== lastCity) options.push({ value: cityPick(city), label: `${city} (כל העיר)` });
    options.push({ value: id, label: name, nested: splitPlace(name).neighborhood || name });
    lastCity = city;
  }
  return options;
}

// Runs of spaces made one, and none at the ends.
const tidySpaces = (s: string) => s.replace(/\s+/g, " ").trim();

// ?driver=: part of a driver's name, as she typed it — spaces tidied, at most
// DRIVER_QUERY_MAX letters; undefined when there's none.
export const DRIVER_QUERY_MAX = 50;
export function driverQueryFrom(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return tidySpaces(value).slice(0, DRIVER_QUERY_MAX) || undefined;
}

// The rides whose driver's name holds the query (any case, any spacing); all of them with none.
export function filterByDriver(rides: RideSummary[], query: string | undefined): RideSummary[] {
  if (!query) return rides;
  const wanted = tidySpaces(query).toLocaleLowerCase();
  return rides.filter((ride) => tidySpaces(ride.driver_name).toLocaleLowerCase().includes(wanted));
}

// How booked a card is: 0 full (no date has a seat left), 2 empty (no date
// has a passenger yet), 1 in between.
const fillRank = (dates: RideSummary[]) =>
  dates.every((ride) => ride.seats_left <= 0) ? 0 : dates.every((ride) => ride.seats_left >= ride.seats) ? 2 : 1;

// One entry per route, so a recurring route's dates share a card (spec C1).
// Full cards first, then partly booked ones, empty ones (no passenger yet)
// last; within each, by driver name (Hebrew order); one driver's
// routes keep the search order, by their first date. Each route's dates stay
// in order.
//
// The two legs of a return trip (spec §6.1) stay side by side, the outbound
// always first, and are placed as one: full only when both legs are, empty
// only when neither has a passenger, and partly booked otherwise.
export function groupByRoute(rides: RideSummary[]): RideSummary[][] {
  const byRoute = new Map<string, RideSummary[]>();
  for (const ride of rides) {
    const dates = byRoute.get(ride.route_id);
    if (dates) dates.push(ride);
    else byRoute.set(ride.route_id, [ride]);
  }

  // A return trip's legs that are both in the results make one unit; any
  // other card is a unit of its own.
  const units = new Map<string, RideSummary[][]>();
  for (const card of byRoute.values()) {
    const key = card[0].pair_id ?? card[0].route_id;
    const unit = units.get(key);
    if (unit) unit.push(card);
    else units.set(key, [card]);
  }
  const legOrder = (card: RideSummary[]) => (card[0].leg === "return" ? 1 : 0);
  const ranked = [...units.values()].map((cards) => {
    const ranks = cards.map(fillRank);
    cards.sort((a, b) => legOrder(a) - legOrder(b));
    return { cards, rank: ranks.every((r) => r === 0) ? 0 : ranks.every((r) => r === 2) ? 2 : 1 };
  });
  return ranked
    .sort((a, b) => a.rank - b.rank || a.cards[0][0].driver_name.localeCompare(b.cards[0][0].driver_name, "he"))
    .flatMap((unit) => unit.cards);
}
