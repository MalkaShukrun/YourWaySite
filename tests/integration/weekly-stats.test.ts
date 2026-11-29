import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { check, createWorld, daysFromToday, DENIED, weekdayOf, type User, type World } from "./support/world";

// The admin page's weekly table (0054). Each test checks a row's change in
// the counts, since the database holds other tests' data.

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

  it("adds up to the daily table's days", async () => {
    const from = lastSunday;
    const [rows, daily] = await Promise.all([
      rowsFrom(from),
      admin.db.rpc("admin_daily_stats", { p_from: from }).then(check) as Promise<(Counts & { day: string })[]>,
    ]);
    for (const row of rows) {
      const inRow = daily.filter((d) => row.first_day <= d.day && d.day <= row.last_day);
      const sum = (key: keyof Counts) => inRow.reduce((s, d) => s + d[key], 0);
      expect(row, `${row.period} ${row.first_day}`).toMatchObject({
        new_users: sum("new_users"), visitors: sum("visitors"), non_driver_visitors: sum("non_driver_visitors"), passengers: sum("passengers"),
      });
    }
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

  it("is for admins only", async () => {
    const member = await w.user("Member");
    expect(check(await member.db.rpc("admin_weekly_stats", { p_from: lastSunday }))).toEqual([]);
    expect((await w.anon.rpc("admin_weekly_stats", { p_from: lastSunday })).error?.code).toBe(DENIED);
  });
});
