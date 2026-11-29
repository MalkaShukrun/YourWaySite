import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { check, createWorld, daysFromToday, DENIED, weekdayOf, type User, type World } from "./support/world";

// The admin page's weekly table (0054), counted as the daily charts were (0042,
// 0044). Each test checks a row's change in the counts, since the database
// holds other tests' data.

type Period = "week" | "day" | "this_week" | "total";
type Row = {
  period: Period;
  first_day: string;
  last_day: string;
  new_users: number;
  visitors: number;
  non_driver_visitors: number;
  passengers: number;
};
type Counts = Omit<Row, "period" | "first_day" | "last_day">;

let w: World;
let admin: User;

const today = daysFromToday(0);
const thisSunday = daysFromToday(-weekdayOf(today));
// Last week's Sunday and Monday: two days of one whole week, whatever today is.
const lastSunday = daysFromToday(-weekdayOf(today) - 7);
const lastMonday = daysFromToday(-weekdayOf(today) - 6);

const rowsFrom = async (from = lastSunday) => check(await admin.db.rpc("admin_weekly_stats", { p_from: from })) as Row[];
// The row of a period; for a week or a day, the one that holds `day`.
const rowOf = async (period: Period, day = today) =>
  (await rowsFrom()).find((r) => r.period === period && r.first_day <= day && day <= r.last_day)!;

async function changeFrom(before: Row): Promise<Counts> {
  const after = await rowOf(before.period, before.first_day);
  return {
    new_users: after.new_users - before.new_users,
    visitors: after.visitors - before.visitors,
    non_driver_visitors: after.non_driver_visitors - before.non_driver_visitors,
    passengers: after.passengers - before.passengers,
  };
}

const none: Counts = { new_users: 0, visitors: 0, non_driver_visitors: 0, passengers: 0 };

beforeAll(async () => {
  w = createWorld();
  admin = await w.user("Admin", { admin: true });
});
afterAll(() => w?.cleanup());

describe("weekly counts (0054)", () => {
  it("returns whole weeks from the given date's Sunday, this week's days, this week, then the total", async () => {
    // A Wednesday two weeks back: its whole week, from Sunday, then last week.
    const twoSundaysBack = daysFromToday(-weekdayOf(today) - 14);
    const rows = await rowsFrom(daysFromToday(-weekdayOf(today) - 11));
    const thisWeek = Array.from({ length: weekdayOf(today) + 1 }, (_, i) => daysFromToday(-weekdayOf(today) + i));
    expect(rows.map((r) => [r.period, r.first_day, r.last_day])).toEqual([
      ["week", twoSundaysBack, daysFromToday(-weekdayOf(today) - 8)],
      ["week", lastSunday, daysFromToday(-weekdayOf(today) - 1)],
      ...thisWeek.map((d) => ["day", d, d]),
      ["this_week", thisSunday, today],
      ["total", twoSundaysBack, today],
    ]);
  });

  it("counts a member once for each day she came in, in a week and in the total", async () => {
    const passenger = await w.user("Passenger");
    const [beforeWeek, beforeToday, beforeTotal] = await Promise.all([rowOf("week", lastSunday), rowOf("day"), rowOf("total")]);
    check(await w.service.from("daily_visits").insert([
      { day: lastSunday, user_id: passenger.id },
      { day: lastMonday, user_id: passenger.id },
    ]));
    check(await passenger.db.rpc("record_visit"));
    check(await passenger.db.rpc("record_visit"));
    const days = (n: number) => ({ ...none, visitors: n, non_driver_visitors: n });
    expect(await changeFrom(beforeWeek)).toEqual(days(2));
    expect(await changeFrom(beforeToday)).toEqual(days(1));
    expect(await changeFrom(beforeTotal)).toEqual(days(3));
  });

  it("adds up: this week is the sum of its days, and the total the sum of the weeks", async () => {
    const rows = await rowsFrom();
    const sum = (period: Period) => {
      const of = rows.filter((r) => r.period === period);
      return Object.fromEntries(Object.keys(none).map((k) => [k, of.reduce((s, r) => s + r[k as keyof Counts], 0)]));
    };
    const thisWeek = rows.find((r) => r.period === "this_week")!;
    const total = rows.find((r) => r.period === "total")!;
    expect(thisWeek).toMatchObject(sum("day"));
    const weeks = sum("week");
    expect(total).toMatchObject(Object.fromEntries(Object.keys(none).map((k) => [k, weeks[k] + thisWeek[k as keyof Counts]])));
  });

  it("counts a new member, and a driver among everyone but not among those without a route", async () => {
    const before = await Promise.all([rowOf("day"), rowOf("this_week"), rowOf("total")]);
    const driver = await w.user("Driver");
    await w.route(driver);
    check(await driver.db.rpc("record_visit"));
    for (const row of before) expect(await changeFrom(row)).toEqual({ ...none, new_users: 1, visitors: 1 });
  });

  it("counts each passenger on a departed ride, once a booking", async () => {
    const [driver, passenger, other] = await Promise.all([w.user("Driver"), w.user("Passenger"), w.user("Other")]);
    const route = await w.route(driver, { date: lastMonday, seats: 4 });
    const before = await Promise.all([rowOf("week", lastMonday), rowOf("total")]);
    await w.bookDirectly(passenger, route, lastMonday);
    await w.bookDirectly(other, route, lastMonday);
    for (const row of before) expect(await changeFrom(row)).toEqual({ ...none, passengers: 2 });
  });

  it("leaves out members who haven't finished sign-up", async () => {
    const before = await rowOf("total");
    const unfinished = await w.user("Unfinished", { phone: null });
    check(await unfinished.db.rpc("record_visit"));
    expect(await changeFrom(before)).toEqual(none);
  });

  it("leaves out a cancelled booking, a cancelled date and a ride still to come", async () => {
    const [driver, passenger] = await Promise.all([w.user("Driver"), w.user("Passenger")]);
    const [cancelledBooking, cancelledDate, upcoming] = await Promise.all([
      w.route(driver, { date: lastMonday }),
      w.route(driver, { date: lastMonday }),
      w.route(driver, { date: today, time: "23:59" }),
    ]);
    const before = await rowOf("total");

    const booking = await w.bookDirectly(passenger, cancelledBooking, lastMonday);
    check(await w.service.from("bookings").update({ status: "cancelled" }).eq("id", booking));
    await w.bookDirectly(passenger, cancelledDate, lastMonday);
    check(await w.service.from("ride_exceptions").insert({ route_id: cancelledDate.id, ride_date: lastMonday, cancelled: true }));
    await w.bookDirectly(passenger, upcoming, today);

    expect(await changeFrom(before)).toEqual(none);
  });

  it("is for admins only, and keeps the visits closed to direct reads", async () => {
    const member = await w.user("Member");
    expect(check(await member.db.rpc("admin_weekly_stats", { p_from: lastSunday }))).toEqual([]);
    expect((await w.anon.rpc("admin_weekly_stats", { p_from: lastSunday })).error?.code).toBe(DENIED);
    expect((await w.anon.rpc("record_visit")).error?.code).toBe(DENIED);
    expect(check(await admin.db.from("daily_visits").select("day"))).toEqual([]);
  });
});
