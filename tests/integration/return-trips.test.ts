import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { check, createWorld, daysFromToday, rideDay, type Route, type User, type World } from "./support/world";

// Return trips (docs/RETURN-TRIP-SPEC.md): an outbound and a return route of
// the same driver, linked as a pair. Each leg stays its own route; the link
// only creates both at once, shows the partner and books both at once.

let w: World;
let driver: User;
let passenger: User;
let other: User;
// Two places' groups, both ways: A ← B and B ← A.
let there: string;
let back: string;
let elsewhere: string;

beforeAll(async () => {
  w = createWorld();
  [driver, passenger, other] = await Promise.all([w.user("Driver"), w.user("Passenger"), w.user("Other")]);
  const a = `IT ${w.tag} הלוך, מרכז`;
  const b = `IT ${w.tag} חזור, מרכז`;
  [there, back, elsewhere] = await Promise.all([
    w.group({ origin: a, destination: b }),
    w.group({ origin: b, destination: a }),
    w.group(),
  ]);
});
afterAll(() => w?.cleanup());

type Row = { id: string; pair_id: string | null; leg: string | null; is_active: boolean; kind: string; weekdays: number[]; ride_date: string | null; out_time: string; group_id: string };
const routeRow = async (id: string) => (await w.service.from("routes").select("*").eq("id", id).single()).data as Row;

const STOPS = [
  { id: "", kind: "pickup", label: "קניון", lat: null, lng: null },
  { id: "", kind: "dropoff", label: "תחנה מרכזית", lat: null, lng: null },
];
const outbound = (overrides: Record<string, unknown> = {}) => ({
  group_id: there,
  kind: "recurring",
  weekdays: [0, 2, 4],
  ride_date: daysFromToday(1),
  out_time: "07:15",
  seats: "4",
  price: "15",
  notes: "",
  ...overrides,
});
const returnLeg = (overrides: Record<string, unknown> = {}) => ({
  group_id: back,
  out_time: "17:30",
  seats: "3",
  price: "12",
  notes: "חזור",
  ...overrides,
});

function savePair(user: User, out = outbound(), ret = returnLeg(), returnStops: object[] = STOPS) {
  return user.db.rpc("save_route_pair", { p_out: out, p_out_stops: STOPS, p_return: ret, p_return_stops: returnStops });
}
async function pair(user = driver, out = outbound(), ret = returnLeg()) {
  const [row] = check(await savePair(user, out, ret)) as { out_route_id: string; return_route_id: string }[];
  return { out: row.out_route_id, ret: row.return_route_id };
}
const stopsOf = async (id: string) =>
  (await w.service.from("stops").select("id, kind").eq("route_id", id)).data as { id: string; kind: string }[];
async function asRoute(id: string): Promise<Route> {
  const stops = await stopsOf(id);
  const row = await routeRow(id);
  return { id, pickup: stops.find((s) => s.kind === "pickup")!.id, dropoff: stops.find((s) => s.kind === "dropoff")!.id, groupId: row.group_id };
}
const routesOf = async (user: User) => (await w.service.from("routes").select("id").eq("driver_id", user.id)).data!.length;

describe("save_route_pair: a ride with its return (§5.1)", () => {
  it("publishes both legs, linked, the return on the outbound's days and date", async () => {
    const { out, ret } = await pair();
    const [o, r] = await Promise.all([routeRow(out), routeRow(ret)]);
    expect(o.pair_id).toBeTruthy();
    expect(r.pair_id).toBe(o.pair_id);
    expect([o.leg, r.leg]).toEqual(["out", "return"]);
    expect(r).toMatchObject({ kind: "recurring", weekdays: [0, 2, 4], ride_date: o.ride_date, group_id: back, out_time: "17:30:00" });
    expect(await stopsOf(ret)).toHaveLength(2);
  });

  it("saves nothing when the return fails, and names the leg", async () => {
    const before = await routesOf(other);
    const { error } = await savePair(other, outbound(), returnLeg(), [STOPS[0]]);
    expect(error?.message).toContain("RETURN_STOPS_REQUIRED");
    expect(await routesOf(other)).toBe(before);
  });

  it("refuses a return at or before the outbound, or in the same group", async () => {
    expect((await savePair(other, outbound(), returnLeg({ out_time: "07:15" }))).error?.message).toContain("RETURN_TIME_ORDER");
    expect((await savePair(other, outbound(), returnLeg({ out_time: "06:00" }))).error?.message).toContain("RETURN_TIME_ORDER");
    expect((await savePair(other, outbound(), returnLeg({ group_id: there }))).error?.message).toContain("RETURN_SAME_GROUP");
    expect(await routesOf(other)).toBe(0);
  });

  it("accepts any other group for the return [Q2]", async () => {
    const { ret } = await pair(driver, outbound(), returnLeg({ group_id: elsewhere }));
    expect((await routeRow(ret)).group_id).toBe(elsewhere);
  });
});

describe("editing a leg (§5.3)", () => {
  const save = (id: string, overrides: Record<string, unknown>) =>
    driver.db.rpc("save_route", { p_route_id: id, p_route: outbound(overrides), p_stops: STOPS });

  it("keeps the return later than the outbound", async () => {
    const { out, ret } = await pair();
    expect((await save(out, { out_time: "18:00" })).error?.message).toContain("RETURN_TIME_ORDER");
    expect((await save(ret, { group_id: back, out_time: "07:00" })).error?.message).toContain("RETURN_TIME_ORDER");
    expect((await save(ret, { group_id: there, out_time: "19:00" })).error?.message).toContain("RETURN_SAME_GROUP");
    // Other days, or a later time, are fine; the other leg doesn't change.
    check(await save(out, { out_time: "06:45", weekdays: [1] }));
    expect(await routeRow(ret)).toMatchObject({ weekdays: [0, 2, 4], out_time: "17:30:00" });
  });

  it("can't link by hand to a route that isn't a whole pair", async () => {
    const solo = await w.route(driver, { groupId: there });
    const { error } = await driver.db.from("routes").update({ pair_id: crypto.randomUUID(), leg: "out" }).eq("id", solo.id);
    expect(error?.message).toContain("CANNOT_LINK");
  });

  // Security: a pair is one driver's. Another driver's route can't take a leg
  // of it — not a taken one, nor one its driver emptied by hand.
  it("another driver can't join her pair", async () => {
    const { out, ret } = await pair();
    const { pair_id } = await routeRow(out);
    const theirs = await w.route(other, { groupId: back, time: "19:00" });
    const join = (leg: string) => other.db.from("routes").update({ pair_id, leg }).eq("id", theirs.id);
    expect((await join("return")).error).toBeTruthy();
    check(await driver.db.from("routes").update({ pair_id: null, leg: null }).eq("id", ret));
    expect((await join("return")).error?.message).toContain("CANNOT_LINK");
    expect((await routeRow(theirs.id)).pair_id).toBeNull();
  });
});

describe("add_opposite_route (§5.5)", () => {
  const add = (routeId: string, time: string, group = back) =>
    driver.db.rpc("add_opposite_route", { p_route_id: routeId, p_route: returnLeg({ out_time: time, group_id: group }), p_stops: STOPS });

  it("links a new route to a booked one without touching it; the earlier is the outbound", async () => {
    const date = rideDay(2);
    const evening = await w.route(driver, { kind: "one_time", date, time: "18:00", groupId: there });
    check(await w.book(passenger, evening, date));
    const morning = check(await add(evening.id, "07:00")) as string;

    const [e, m] = await Promise.all([routeRow(evening.id), routeRow(morning)]);
    expect(m).toMatchObject({ kind: "one_time", ride_date: date, leg: "out", pair_id: e.pair_id });
    expect(e.leg).toBe("return");
    expect(e.out_time).toBe("18:00:00");
  });

  it("refuses a route already paired, the same time or group, or a one-time ride that departed", async () => {
    const { out } = await pair();
    expect((await add(out, "20:00")).error?.message).toContain("ALREADY_PAIRED");
    const solo = await w.route(driver, { groupId: there, time: "08:00" });
    expect((await add(solo.id, "08:00")).error?.message).toContain("RETURN_TIME_ORDER");
    expect((await add(solo.id, "17:00", there)).error?.message).toContain("RETURN_SAME_GROUP");
    const past = await w.route(driver, { kind: "one_time", date: daysFromToday(-1), groupId: there });
    expect((await add(past.id, "17:00")).error?.message).toContain("ROUTE_NOT_FOUND");
  });
});

describe("link_routes and unlink_route (§5.5a, §5.6)", () => {
  it("links two of her routes, booked ones too, and unlinks them", async () => {
    const date = rideDay(1);
    const a = await w.route(driver, { kind: "recurring", weekdays: [0, 1, 2, 3, 4, 5], time: "16:00", groupId: back });
    const b = await w.route(driver, { kind: "recurring", weekdays: [1, 3], time: "07:00", groupId: there });
    check(await w.book(passenger, a, date));
    check(await driver.db.rpc("link_routes", { p_route_id: a.id, p_other_route_id: b.id }));
    expect((await routeRow(a.id)).leg).toBe("return");
    expect((await routeRow(b.id)).leg).toBe("out");

    check(await driver.db.rpc("unlink_route", { p_route_id: a.id }));
    expect(await routeRow(a.id)).toMatchObject({ pair_id: null, leg: null, is_active: true });
    expect(await routeRow(b.id)).toMatchObject({ pair_id: null, leg: null, is_active: true });
  });

  it("refuses different kinds, no shared day, the same time, or someone else's route", async () => {
    const link = (x: Route, y: Route, user = driver) => user.db.rpc("link_routes", { p_route_id: x.id, p_other_route_id: y.id });
    const recurring = await w.route(driver, { kind: "recurring", weekdays: [0], time: "07:00", groupId: there });
    const oneTime = await w.route(driver, { kind: "one_time", time: "17:00", groupId: back });
    const otherDay = await w.route(driver, { kind: "recurring", weekdays: [1], time: "17:00", groupId: back });
    const sameTime = await w.route(driver, { kind: "recurring", weekdays: [0], time: "07:00", groupId: back });
    const hers = await w.route(other, { kind: "recurring", weekdays: [0], time: "17:00", groupId: back });
    expect((await link(recurring, oneTime)).error?.message).toContain("CANNOT_LINK");
    expect((await link(recurring, otherDay)).error?.message).toContain("CANNOT_LINK");
    expect((await link(recurring, sameTime)).error?.message).toContain("CANNOT_LINK");
    expect((await link(recurring, hers)).error?.message).toContain("ROUTE_NOT_FOUND");
  });
});

describe("removing a leg (§3.2, §5.7)", () => {
  it("alone: the other leg becomes standalone and keeps its bookings", async () => {
    const date = rideDay(1);
    const { out, ret } = await pair(driver, outbound({ weekdays: [0, 1, 2, 3, 4, 5] }));
    check(await w.book(passenger, await asRoute(ret), date));
    check(await w.book(passenger, await asRoute(out), date));

    check(await driver.db.rpc("remove_route", { p_route_id: out, p_with_partner: false }));
    expect(await routeRow(out)).toMatchObject({ is_active: false, pair_id: null });
    expect(await routeRow(ret)).toMatchObject({ is_active: true, pair_id: null, leg: null });
    const { data: kept } = await w.service.from("ride_exceptions").select("cancelled").eq("route_id", ret);
    expect(kept).toEqual([]);
    const { data: gone } = await w.service.from("ride_exceptions").select("ride_date, cancelled").eq("route_id", out);
    expect(gone).toEqual([{ ride_date: date, cancelled: true }]);
  });

  it("with its partner: both are removed, each by today's rules", async () => {
    const { out, ret } = await pair();
    check(await driver.db.rpc("remove_route", { p_route_id: ret, p_with_partner: true }));
    expect(await routeRow(out)).toMatchObject({ is_active: false, pair_id: null });
    expect(await routeRow(ret)).toMatchObject({ is_active: false, pair_id: null });
  });

  it("removing it directly unlinks it too", async () => {
    const { out, ret } = await pair();
    check(await driver.db.from("routes").update({ is_active: false }).eq("id", ret));
    expect(await routeRow(out)).toMatchObject({ is_active: true, pair_id: null, leg: null });
  });
});

describe("passengers see the partner (§6.1, §6.2)", () => {
  type Ride = Record<string, unknown>;
  const getRide = async (id: string, date: string) =>
    (check(await passenger.db.rpc("get_ride", { p_route_id: id, p_date: date })) as Ride[])[0];

  it("get_ride has the partner on that date, and search the partner's time", async () => {
    const date = rideDay(1);
    const { out, ret } = await pair(driver, outbound({ weekdays: [0, 1, 2, 3, 4, 5] }), returnLeg({ seats: "1" }));
    expect(await getRide(out, date)).toMatchObject({
      leg: "out",
      partner_route_id: ret,
      partner_leg: "return",
      partner_time: "17:30:00",
      partner_seats_left: 1,
      partner_price: 12,
      partner_available: true,
      partner_my_booking_id: null,
    });

    // Booking both, one leg at a time: a full return doesn't stop the outbound.
    check(await w.book(other, await asRoute(ret), date));
    expect((await w.book(passenger, await asRoute(ret), date)).error?.message).toContain("RIDE_FULL");
    check(await w.book(passenger, await asRoute(out), date));
    expect(await getRide(out, date)).toMatchObject({ partner_seats_left: 0, partner_my_booking_id: null });

    const results = check(await passenger.db.rpc("search_rides", { p_group_id: there, p_date: date })) as Ride[];
    const pairId = (await routeRow(out)).pair_id;
    expect(pairId).toBeTruthy();
    expect(results.find((r) => r.route_id === out)).toMatchObject({ leg: "out", pair_id: pairId, partner_time: "17:30:00" });

    // The driver cancels the return for that date: no longer offered with it.
    check(await driver.db.from("ride_exceptions").upsert({ route_id: ret, ride_date: date, cancelled: true }));
    expect(await getRide(out, date)).toMatchObject({ partner_available: false });
    const again = check(await passenger.db.rpc("search_rides", { p_group_id: there, p_date: date })) as Ride[];
    expect(again.find((r) => r.route_id === out)).toMatchObject({ leg: "out", partner_time: null });
  });

  it("a standalone route has no partner", async () => {
    const solo = await w.route(driver, { groupId: there, kind: "recurring" });
    expect(await getRide(solo.id, rideDay(1))).toMatchObject({ leg: null, partner_route_id: null, partner_available: null });
    const results = check(await passenger.db.rpc("search_rides", { p_group_id: there, p_date: rideDay(1) })) as Ride[];
    expect(results.find((r) => r.route_id === solo.id)).toMatchObject({ leg: null, pair_id: null, partner_time: null });
  });

  it("my_bookings and driver_rides carry the leg and the pair", async () => {
    const date = rideDay(1);
    const { out, ret } = await pair(driver, outbound({ weekdays: [0, 1, 2, 3, 4, 5] }));
    check(await w.book(passenger, await asRoute(out), date));
    const mine = check(await passenger.db.rpc("my_bookings")) as Ride[];
    const pairId = (await routeRow(out)).pair_id;
    expect(mine.find((b) => b.route_id === out)).toMatchObject({ leg: "out", pair_id: pairId });

    const day = check(await driver.db.rpc("driver_rides", { p_date: date })) as Ride[];
    expect(day.find((r) => r.route_id === out)).toMatchObject({
      leg: "out", pair_id: pairId, partner_route_id: ret, partner_time: "17:30:00", partner_cancellable: true,
    });
  });
});

describe("emails (§6.4)", () => {
  it("booking both legs queues two rides, each with its pair and leg, in one email", async () => {
    const date = rideDay(1);
    const { out, ret } = await pair(driver, outbound({ weekdays: [0, 1, 2, 3, 4, 5] }));
    // What other tests left waiting, so the 50-member limit can't leave ours out.
    check(await w.service.from("email_outbox").update({ sent_at: new Date().toISOString() }).is("sent_at", null));
    check(await w.book(passenger, await asRoute(out), date));
    check(await w.book(passenger, await asRoute(ret), date));

    type Claimed = { kind: string; to_email: string; rides: { leg: string; pair_id: string; out_time: string }[] };
    const emails = (check(await w.service.rpc("claim_ride_emails")) as Claimed[]).filter((e) => e.to_email === passenger.email);
    const pairId = (await routeRow(out)).pair_id;
    expect(emails).toHaveLength(1);
    expect(emails[0].rides).toEqual([
      expect.objectContaining({ leg: "out", pair_id: pairId, out_time: "07:15" }),
      expect.objectContaining({ leg: "return", pair_id: pairId, out_time: "17:30" }),
    ]);
  });
});

describe("linking the obvious pairs already published (§7.2)", () => {
  it("links a unique exact-reverse pair and skips ambiguous ones", async () => {
    const driver2 = await w.user("Driver2");
    const run = async () => check(await w.service.rpc("link_obvious_route_pairs", { p_driver_id: driver2.id })) as number;
    // A unique pair: same days, reverse groups, different times.
    const morning = await w.route(driver2, { kind: "recurring", weekdays: [0, 2], time: "07:00", groupId: there });
    const evening = await w.route(driver2, { kind: "recurring", weekdays: [2, 0], time: "17:00", groupId: back });
    // Not a match: other days.
    await w.route(driver2, { kind: "recurring", weekdays: [1], time: "17:00", groupId: back });
    // Ambiguous: two one-time morning rides and one evening ride on the same date.
    const date = rideDay(3);
    const ambiguous = await Promise.all([
      w.route(driver2, { kind: "one_time", date, time: "07:00", groupId: there }),
      w.route(driver2, { kind: "one_time", date, time: "08:00", groupId: there }),
      w.route(driver2, { kind: "one_time", date, time: "17:00", groupId: back }),
    ]);

    expect(await run()).toBe(1);
    expect(await routeRow(morning.id)).toMatchObject({ leg: "out" });
    expect((await routeRow(evening.id)).pair_id).toBe((await routeRow(morning.id)).pair_id);
    for (const r of ambiguous) expect((await routeRow(r.id)).pair_id).toBeNull();
    // Running it again links nothing twice.
    expect(await run()).toBe(0);
  });

  it("is for maintenance only", async () => {
    const { error } = await driver.db.rpc("link_obvious_route_pairs", { p_driver_id: driver.id });
    expect(error).not.toBeNull();
  });
});
