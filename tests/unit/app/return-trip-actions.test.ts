import { beforeEach, describe, expect, it, vi } from "vitest";
import { refresh } from "next/cache";
import type { ReturnValues, RouteValues } from "@/lib/validation/route";
import { createSupabaseMock } from "../helpers/supabase-mock";
import { runAction } from "../helpers/run-action";
import { ID } from "../helpers/fixtures";

// Return trips' server actions (docs/RETURN-TRIP-SPEC.md): a ride with its
// return (§5.1), the other direction (§5.5), linking (§5.5a, §5.6), booking
// both legs (§6.2) and cancelling both (§6.3).

const sb = vi.hoisted(() => ({ mock: null as unknown as ReturnType<typeof createSupabaseMock> }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sb.mock.client }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn(async () => ({ id: ID.driver })) }));
sb.mock = createSupabaseMock();
const { addOppositeRoute, linkRoutes, saveRoute, saveRoutePair, unlinkRoute } = await import("@/app/(app)/(driver)/actions");
const { bookRide, cancelBooking } = await import("@/app/(app)/(passenger)/actions");

const STOPS: RouteValues["stops"] = [
  { id: "", kind: "pickup", label: "קניון", lat: null, lng: null },
  { id: "", kind: "dropoff", label: "תחנה מרכזית", lat: null, lng: null },
];
const out = (overrides: Partial<RouteValues> = {}): RouteValues => ({
  groupId: ID.group, kind: "recurring", weekdays: [0, 2], rideDate: "2026-11-01", outTime: "07:15",
  seats: "4", price: "15", notes: "", stops: STOPS, ...overrides,
});
const ret = (overrides: Partial<ReturnValues> = {}): ReturnValues => ({
  groupId: ID.group2, outTime: "17:30", seats: "3", price: "12", notes: " חזור ", stops: STOPS, ...overrides,
});

beforeEach(() => sb.mock.reset());

describe("saveRoutePair (§5.1)", () => {
  it("publishes both legs in one call and says so", async () => {
    expect(await runAction(() => saveRoutePair(out(), ret()))).toEqual({ redirectedTo: "/routes?saved=pair" });
    expect(sb.mock.client.rpc).toHaveBeenCalledWith("save_route_pair", {
      p_out: { group_id: ID.group, kind: "recurring", weekdays: [0, 2], ride_date: "2026-11-01", out_time: "07:15", seats: "4", price: "15", notes: "" },
      p_out_stops: STOPS,
      p_return: { group_id: ID.group2, out_time: "17:30", seats: "3", price: "12", notes: "חזור" },
      p_return_stops: STOPS,
    });
  });

  it.each([
    ["the same group", ret({ groupId: ID.group }), "נסיעת החזור צריכה להיות בכיוון ההפוך."],
    ["a return before the outbound", ret({ outTime: "06:00" }), "שעת החזור צריכה להיות אחרי שעת היציאה."],
    ["a return without stops", ret({ stops: [] }), "בנסיעת החזור: יש להוסיף לפחות תחנת איסוף אחת"],
    ["a return without a time", ret({ outTime: "" }), "בנסיעת החזור: יש לבחור שעה"],
  ])("refuses %s without touching the database", async (_name, values, message) => {
    expect(await runAction(() => saveRoutePair(out(), values))).toEqual({ error: message });
    expect(sb.mock.client.rpc).not.toHaveBeenCalled();
  });

  it("names the leg the database refused", async () => {
    sb.mock.onRpc("save_route_pair", { error: { message: "RETURN_STOPS_REQUIRED" } });
    expect(await runAction(() => saveRoutePair(out(), ret()))).toEqual({
      error: "בנסיעת החזור: יש להגדיר לפחות תחנת איסוף אחת ותחנת הורדה אחת.",
    });
  });
});

describe("editing one leg of a pair (§5.3)", () => {
  it("names both legs when the new time breaks their order", async () => {
    sb.mock.onRpc("save_route", { error: { message: "RETURN_TIME_ORDER" } });
    expect(await runAction(() => saveRoute(out({ outTime: "18:00" }), ID.route))).toEqual({
      error: "נסיעת החזור צריכה לצאת אחרי נסיעת ההלוך. כדי לשנות את הסדר, בטלי קודם את הקישור.",
    });
  });
});

describe("addOppositeRoute (§5.5)", () => {
  it("adds the other direction to her route", async () => {
    expect(await runAction(() => addOppositeRoute(ID.route, ret({ outTime: "06:00" })))).toEqual({ redirectedTo: "/routes?saved=opposite" });
    expect(sb.mock.client.rpc).toHaveBeenCalledWith("add_opposite_route", {
      p_route_id: ID.route,
      p_route: { group_id: ID.group2, out_time: "06:00", seats: "3", price: "12", notes: "חזור" },
      p_stops: STOPS,
    });
  });

  it.each([
    ["ALREADY_PAIRED", "הנסיעה כבר מקושרת לנסיעה אחרת. כדי לקשר מחדש, בטלי קודם את הקישור הקיים."],
    ["RETURN_TIME_ORDER", "השעה צריכה להיות שונה משעת הנסיעה הקיימת."],
    ["RETURN_SAME_GROUP", "הנסיעה החדשה צריכה להיות בכיוון ההפוך לנסיעה הקיימת."],
    ["ROUTE_NOT_FOUND", "המסלול לא נמצא."],
  ])("maps %s", async (code, message) => {
    sb.mock.onRpc("add_opposite_route", { error: { message: code } });
    expect(await runAction(() => addOppositeRoute(ID.route, ret()))).toEqual({ error: message });
  });
});

describe("linkRoutes and unlinkRoute (§5.5a, §5.6)", () => {
  it("links and unlinks, each with its notice", async () => {
    expect(await runAction(() => linkRoutes(ID.route, ID.route2))).toEqual({ redirectedTo: "/routes?saved=linked" });
    expect(sb.mock.client.rpc).toHaveBeenCalledWith("link_routes", { p_route_id: ID.route, p_other_route_id: ID.route2 });
    expect(await runAction(() => unlinkRoute(ID.route))).toEqual({ redirectedTo: "/routes?saved=unlinked" });
    expect(sb.mock.client.rpc).toHaveBeenCalledWith("unlink_route", { p_route_id: ID.route });
  });

  it("explains a link the database refuses", async () => {
    sb.mock.onRpc("link_routes", { error: { message: "CANNOT_LINK" } });
    expect(await runAction(() => linkRoutes(ID.route, ID.route2))).toEqual({
      error: "אפשר לקשר רק שתי נסיעות שלך מאותו סוג, בקבוצות נסיעה שונות, עם יום נסיעה משותף ובשעות שונות.",
    });
  });
});

describe("bookRide with the other leg (§6.2)", () => {
  const PARTNER = "44444444-4444-4444-8444-444444444446";
  const input = (dates: string[], partnerDates: string[]) => ({
    routeId: ID.route,
    dates,
    pickupStopId: ID.pickup,
    dropoffStopId: ID.dropoff,
    partner: { routeId: PARTNER, leg: "return" as const, dates: partnerDates, pickupStopId: ID.dropoff, dropoffStopId: ID.pickup },
  });
  const booked = () => sb.mock.client.rpc.mock.calls.map(([, a]) => `${(a as { p_route_id: string }).p_route_id === PARTNER ? "return" : "out"} ${(a as { p_date: string }).p_date}`);

  it("books each date's leg, then the partner on its dates, each on its own", async () => {
    expect(await runAction(() => bookRide(input(["2026-11-02", "2026-11-03"], ["2026-11-02"])))).toEqual({ redirectedTo: "/my-rides?booked=many" });
    expect(booked()).toEqual(["out 2026-11-02", "return 2026-11-02", "out 2026-11-03"]);
  });

  it("keeps what was booked and lists what wasn't, by date and leg [Q5]", async () => {
    sb.mock.onRpc("book_ride", { data: "b1" }, { error: { message: "RIDE_FULL" } }, { data: "b3" }, { data: "b4" });
    expect(await runAction(() => bookRide(input(["2026-11-03", "2026-11-04"], ["2026-11-03", "2026-11-04"])))).toEqual({
      error: "נרשמת ל־3 מתוך 4 נסיעות. לא נרשמת ל: ג 3.11 חזור — הנסיעה התמלאה — אין יותר מקומות פנויים.",
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("refuses a malformed partner", async () => {
    const bad = { ...input(["2026-11-02"], ["2026-11-02"]), partner: { ...input([], []).partner, routeId: "x" } };
    expect(await runAction(() => bookRide(bad))).toEqual({ error: "יש לבחור תחנת איסוף ותחנת הורדה מהרשימה." });
    expect(sb.mock.client.rpc).not.toHaveBeenCalled();
  });
});

describe("cancelBooking with the other leg (§6.3)", () => {
  it("cancels both bookings, one after the other", async () => {
    expect(await runAction(() => cancelBooking(ID.booking, ID.route2))).toEqual({ redirectedTo: "/my-rides?cancelled=1" });
    expect(sb.mock.client.rpc.mock.calls).toEqual([
      ["cancel_booking", { p_booking_id: ID.booking }],
      ["cancel_booking", { p_booking_id: ID.route2 }],
    ]);
  });

  // The clicked row is gone after the first cancellation, so the page says it.
  it("moves to my rides with the reason when only the first went", async () => {
    sb.mock.onRpc("cancel_booking", { data: null }, { error: { message: "RIDE_DEPARTED" } });
    expect(await runAction(() => cancelBooking(ID.booking, ID.route2))).toEqual({
      redirectedTo: "/my-rides?cancelled=partial&reason=RIDE_DEPARTED",
    });
  });

  it("keeps the error in place when nothing was cancelled", async () => {
    sb.mock.onRpc("cancel_booking", { error: { message: "RIDE_DEPARTED" } });
    expect(await runAction(() => cancelBooking(ID.booking, ID.route2))).toEqual({ error: "הנסיעה כבר יצאה — אי אפשר לבטל." });
    expect(sb.mock.client.rpc).toHaveBeenCalledOnce();
  });
});
