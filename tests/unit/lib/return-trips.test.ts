import { describe, expect, it } from "vitest";
import { canLink, isCurrentRoute, likelyPartner, reversedStops, reverseGroupOf, withPartnersTogether } from "@/lib/driver/pairs";
import { matchingStopId, partnerBooking } from "@/lib/rides/pairs";
import { bookingErrorCode, cancelNotice } from "@/lib/rides/booking-messages";
import { returnIssues, returnSchema, routeFormSchema } from "@/lib/validation/route";
import { buildRideEmail, roundTrips, type RideEmail } from "@/supabase/functions/daily-passenger-email/ride-emails";
import type { DriverRoute } from "@/lib/driver/types";
import type { RideGroup, Stop } from "@/lib/rides/types";
import { booking, ID } from "../helpers/fixtures";

// Return trips (docs/RETURN-TRIP-SPEC.md): the rules the screens and emails
// share — reversing stops, keeping legs together, what can be linked, the
// return's checks, matching stops when booking both, and round-trip subjects.

const NOW = "2026-11-01 12:00";

const route = (overrides: Partial<DriverRoute> = {}): DriverRoute => ({
  id: ID.route,
  kind: "recurring",
  group_id: ID.group,
  weekdays: [0, 2, 4],
  ride_date: "2026-11-01",
  out_time: "07:15:00",
  ride_cancelled: false,
  seats: 4,
  price: 15,
  notes: null,
  origin: "בית שמש",
  destination: "ירושלים",
  pair_id: null,
  leg: null,
  ...overrides,
});

describe("reversedStops (§5.1)", () => {
  it("makes the drop-offs the pickups and the pickups the drop-offs, each last first, as new stops", () => {
    const stops = [
      { id: ID.pickup, kind: "pickup" as const, label: "א", lat: 31.7, lng: 35 },
      { id: "", kind: "pickup" as const, label: "ב", lat: null, lng: null },
      { id: ID.dropoff, kind: "dropoff" as const, label: "ג", lat: 31.8, lng: 35.2 },
      { id: "", kind: "dropoff" as const, label: "ד", lat: null, lng: null },
    ];
    expect(reversedStops(stops)).toEqual([
      { id: "", kind: "pickup", label: "ד", lat: null, lng: null },
      { id: "", kind: "pickup", label: "ג", lat: 31.8, lng: 35.2 },
      { id: "", kind: "dropoff", label: "ב", lat: null, lng: null },
      { id: "", kind: "dropoff", label: "א", lat: 31.7, lng: 35 },
    ]);
  });
});

describe("withPartnersTogether (§5.2)", () => {
  it("keeps the order, with each pair together, outbound first", () => {
    const ret = route({ id: "r", pair_id: "p", leg: "return" });
    const solo = route({ id: "s" });
    const out = route({ id: "o", pair_id: "p", leg: "out" });
    expect(withPartnersTogether([ret, solo, out]).map((g) => g.map((r) => r.id))).toEqual([["o", "r"], ["s"]]);
  });
});

describe("canLink (§5.5a)", () => {
  const other = (overrides: Partial<DriverRoute> = {}) => route({ id: ID.route2, group_id: ID.group2, out_time: "17:00:00", weekdays: [2], ...overrides });

  it("takes two standalone routes of the same kind, a day in common, other groups and times", () => {
    expect(canLink(route(), other(), NOW)).toBe(true);
  });

  it.each([
    ["the same group", { group_id: ID.group }],
    ["the same time", { out_time: "07:15:00" }],
    ["no day in common", { weekdays: [1, 3] }],
    ["another kind", { kind: "one_time" as const }],
    ["a route already paired", { pair_id: "p", leg: "return" as const }],
  ])("refuses %s", (_name, overrides) => {
    expect(canLink(route(), other(overrides), NOW)).toBe(false);
  });

  it("needs one-time rides on the same date that haven't left or been cancelled", () => {
    const oneTime = (overrides: Partial<DriverRoute> = {}) => route({ kind: "one_time", weekdays: [], ride_date: "2026-11-03", ...overrides });
    expect(canLink(oneTime(), other({ kind: "one_time", weekdays: [], ride_date: "2026-11-03" }), NOW)).toBe(true);
    expect(canLink(oneTime(), other({ kind: "one_time", weekdays: [], ride_date: "2026-11-04" }), NOW)).toBe(false);
    expect(canLink(oneTime({ ride_cancelled: true }), other({ kind: "one_time", weekdays: [], ride_date: "2026-11-03" }), NOW)).toBe(false);
    expect(isCurrentRoute(oneTime({ ride_date: "2026-11-01" }), NOW)).toBe(false);
  });
});

describe("reverseGroupOf (§5.1)", () => {
  const group = (id: string, origin: string, destination: string) => ({ id, origin, destination }) as RideGroup;
  const places = (origin: string, destination: string) => ({ origin, destination });
  const groups = [
    group("a", "בית שמש, רמה ג", "ירושלים, הר חוצבים"),
    group("b", "ירושלים, הר חוצבים", "בית שמש, רמה ג"),
    group("c", "ירושלים, גבעת שאול", "בית שמש, רמה א"),
    group("d", "ירושלים, גבעת שאול", "בית שמש, רמה ב"),
    group("e", "בני ברק, רבי עקיבא", "בית שמש, רמה א"),
  ];

  it("takes origin and destination swapped", () => {
    expect(reverseGroupOf(groups, groups[0])?.id).toBe("b");
  });

  // A route whose own group was hidden since is matched by its places.
  it("works from a route's places, not only a visible group", () => {
    expect(reverseGroupOf(groups, places("בית שמש, רמה ג", "ירושלים, הר חוצבים"))?.id).toBe("b");
  });

  it("otherwise takes the closest group between the same two cities", () => {
    // From רמה ד to הר חוצבים: b, c and d go ירושלים → בית שמש; only b starts at הר חוצבים.
    expect(reverseGroupOf(groups, places("בית שמש, רמה ד", "ירושלים, הר חוצבים"))?.id).toBe("b");
  });

  it("leaves it empty rather than guess between equally close groups, or with none", () => {
    // b starts where she arrives, c ends where she left: equally close.
    expect(reverseGroupOf(groups, places("בית שמש, רמה א", "ירושלים, הר חוצבים"))).toBeUndefined();
    expect(reverseGroupOf(groups, places("בית שמש, רמה ד", "ירושלים, גבעת שאול"))).toBeUndefined();
    expect(reverseGroupOf(groups, places("בית שמש, רמה ג", "חיפה"))).toBeUndefined();
    expect(reverseGroupOf(groups, undefined)).toBeUndefined();
  });
});

describe("likelyPartner (§5.5a)", () => {
  const from = { origin: "בית שמש, רמה ג", destination: "ירושלים, הר חוצבים" };
  const route = (id: string, origin: string, destination: string) => ({ id, origin, destination });
  const back = route("r1", "ירושלים, הר חוצבים", "בית שמש, רמה ג");
  const other = route("r2", "בני ברק, רבי עקיבא", "בית שמש, רמה א");

  it("takes the only candidate, or the only one going the other way", () => {
    expect(likelyPartner(from, [other])?.id).toBe("r2");
    expect(likelyPartner(from, [other, back])?.id).toBe("r1");
  });

  it("leaves the choice to her when two go the other way, or none", () => {
    expect(likelyPartner(from, [back, { ...back, id: "r3" }])).toBeUndefined();
    expect(likelyPartner(from, [other, route("r4", "חיפה", "בית שמש, רמה א")])).toBeUndefined();
    expect(likelyPartner(from, [])).toBeUndefined();
  });
});

describe("the return's checks (§4)", () => {
  const ret = { groupId: ID.group2, outTime: "17:30", seats: "3", price: "12", notes: "", stops: [
    { id: "", kind: "pickup" as const, label: "קניון", lat: null, lng: null },
    { id: "", kind: "dropoff" as const, label: "תחנה", lat: null, lng: null },
  ] };

  it.each([
    ["no group", { groupId: "" }, "יש לבחור קבוצת נסיעה"],
    ["no time", { outTime: "" }, "יש לבחור שעה"],
    ["9 seats", { seats: "9" }, "בין 1 ל־8 מקומות"],
    ["no drop-off", { stops: [ret.stops[0]] }, "יש להוסיף לפחות תחנת הורדה אחת"],
  ])("refuses %s", (_name, overrides, message) => {
    const result = returnSchema.safeParse({ ...ret, ...overrides });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(message);
  });

  it("wants another group and a later time [Q3]; the other direction only another time", () => {
    const out = { groupId: ID.group, outTime: "17:30" };
    expect(returnIssues(out, { groupId: ID.group, outTime: "17:30" }, "pair").map((i) => i.message)).toEqual([
      "נסיעת החזור צריכה להיות בכיוון ההפוך",
      "שעת החזור צריכה להיות אחרי שעת היציאה",
    ]);
    expect(returnIssues(out, { groupId: ID.group2, outTime: "07:00" }, "pair").map((i) => i.path)).toEqual(["outTime"]);
    expect(returnIssues(out, { groupId: ID.group2, outTime: "07:00" }, "opposite")).toEqual([]);
    expect(returnIssues(out, { groupId: ID.group, outTime: "17:30" }, "opposite").map((i) => i.message)).toEqual([
      "הנסיעה החדשה צריכה להיות בכיוון ההפוך לנסיעה הקיימת",
      "השעה צריכה להיות שונה משעת הנסיעה הקיימת",
    ]);
  });

  it("the editor checks the return only when it's on", () => {
    const form = {
      groupId: ID.group, kind: "recurring" as const, weekdays: [0], rideDate: "2026-11-01", outTime: "07:15",
      seats: "4", price: "15", notes: "", stops: ret.stops,
      ret: { ...ret, groupId: "", outTime: "" },
    };
    expect(routeFormSchema("pair").safeParse({ ...form, hasReturn: false }).success).toBe(true);
    const on = routeFormSchema("pair").safeParse({ ...form, hasReturn: true });
    expect(on.error?.issues[0]).toMatchObject({ path: ["ret", "groupId"], message: "יש לבחור קבוצת נסיעה" });
  });
});

describe("matchingStopId (§6.2)", () => {
  const stops: Stop[] = [
    { id: "p1", kind: "pickup", label: "צומת", lat: null, lng: null },
    { id: "p2", kind: "pickup", label: "תחנה מרכזית ", lat: null, lng: null },
    { id: "d1", kind: "dropoff", label: "קניון", lat: null, lng: null },
  ];

  it("takes the stop with the same name, otherwise the first of its kind", () => {
    expect(matchingStopId(stops, "pickup", "תחנה מרכזית")).toBe("p2");
    expect(matchingStopId(stops, "pickup", "מקום אחר")).toBe("p1");
    expect(matchingStopId(stops, "dropoff", undefined)).toBe("d1");
  });
});

describe("the notice after cancelling (§6.3)", () => {
  it("says what was cancelled, and why the second one wasn't", () => {
    expect(cancelNotice("1", undefined)).toBe("ההרשמה בוטלה");
    expect(cancelNotice("partial", "RIDE_DEPARTED")).toBe(
      "ההרשמה לנסיעה אחת בוטלה, אבל ההרשמה לנסיעה השנייה לא בוטלה: הנסיעה כבר יצאה — אי אפשר לבטל.",
    );
    // An unknown or missing reason in the URL never shows text of its own.
    expect(cancelNotice("partial", "<b>hi</b>")).toBe(
      "ההרשמה לנסיעה אחת בוטלה, אבל ההרשמה לנסיעה השנייה לא בוטלה: משהו השתבש. נסי שוב בעוד רגע.",
    );
    expect(cancelNotice(undefined, undefined)).toBe("");
  });

  it("reads the code out of a database error", () => {
    expect(bookingErrorCode({ message: "ERROR: BOOKING_NOT_FOUND" })).toBe("BOOKING_NOT_FOUND");
    expect(bookingErrorCode({ message: "connection lost" })).toBe("");
  });
});

describe("partnerBooking (§6.3)", () => {
  const out = booking({ booking_id: "b1", route_id: ID.route, pair_id: "p", leg: "out" });
  const ret = booking({ booking_id: "b2", route_id: ID.route2, pair_id: "p", leg: "return" });

  it("finds her booking on the other leg the same day", () => {
    expect(partnerBooking(out, [out, ret])?.booking_id).toBe("b2");
  });

  it("not on another day, nor one the driver cancelled, nor for a standalone route", () => {
    expect(partnerBooking(out, [out, { ...ret, ride_date: "2026-11-02" }])).toBeUndefined();
    expect(partnerBooking(out, [out, { ...ret, ride_cancelled: true }])).toBeUndefined();
    expect(partnerBooking(booking(), [booking(), ret])).toBeUndefined();
  });
});

describe("round-trip email subjects (§6.4)", () => {
  type Ride = RideEmail["rides"][number];
  const leg = (overrides: Partial<Ride>): Ride => ({
    ride_date: "2026-11-02", out_time: "07:15", origin: "ירושלים", destination: "בני ברק",
    pickup: "תחנה", dropoff: "רחוב", driver_name: "דנה", pair_id: "p", leg: "out", ...overrides,
  });
  const pairOn = (date: string, pair = "p") => [
    leg({ ride_date: date, pair_id: pair }),
    leg({ ride_date: date, pair_id: pair, leg: "return", out_time: "17:30", origin: "בני ברק", destination: "ירושלים" }),
  ];
  const email = (kind: RideEmail["kind"], rides: Ride[]): RideEmail => ({ ids: [1], kind, to_name: "רחל", to_email: "r@example.test", rides });

  it("one pair on one date: the outbound's date and time", () => {
    const rides = pairOn("2026-11-02");
    expect(buildRideEmail(email("booked", rides)).subject).toBe("נרשמת להלוך וחזור: יום שני, 2 בנובמבר, 07:15");
    expect(buildRideEmail(email("cancelled", rides)).subject).toBe("ההרשמה להלוך וחזור בוטלה: יום שני, 2 בנובמבר, 07:15");
    expect(buildRideEmail(email("ride_cancelled", rides)).subject).toBe("הנהגת ביטלה את ההלוך והחזור: יום שני, 2 בנובמבר, 07:15");
    const { text } = buildRideEmail(email("booked", rides));
    expect(text).toContain("ההרשמה שלך להלוך וחזור נקלטה:");
    expect(text).toContain("17:30 · בני ברק ← ירושלים");
  });

  it("pairs on several dates: how many days", () => {
    const rides = [...pairOn("2026-11-02"), ...pairOn("2026-11-03"), ...pairOn("2026-11-04")];
    expect(roundTrips(rides)).toHaveLength(3);
    expect(buildRideEmail(email("booked", rides)).subject).toBe("נרשמת להלוך וחזור ל־3 ימים");
    expect(buildRideEmail(email("cancelled", rides)).subject).toBe("ההרשמה להלוך וחזור ל־3 ימים בוטלה");
    expect(buildRideEmail(email("ride_cancelled", rides)).subject).toBe("הנהגת ביטלה את ההלוך והחזור ל־3 ימים");
  });

  it("keeps today's subject for a pair plus another ride, or legs on different dates", () => {
    const withOther = [...pairOn("2026-11-02"), leg({ pair_id: undefined, leg: undefined })];
    expect(roundTrips(withOther)).toBeNull();
    expect(buildRideEmail(email("booked", withOther)).subject).toBe("נרשמת ל־3 נסיעות");
    const apart = [leg({}), leg({ ride_date: "2026-11-03", leg: "return" })];
    expect(buildRideEmail(email("booked", apart)).subject).toBe("נרשמת ל־2 נסיעות");
  });

  it("keeps the driver's own subject when a passenger cancels both legs", () => {
    expect(buildRideEmail(email("passenger_cancelled", pairOn("2026-11-02"))).subject).toBe("2 ביטולי הרשמה לנסיעות שלך");
  });
});
