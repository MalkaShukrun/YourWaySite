"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { firstIssue, messageForCode } from "@/lib/utils/action-errors";
import { addPassengerSchema, type AddPassengerValues } from "@/lib/validation/passenger";
import {
  OPPOSITE_SAME_GROUP,
  OPPOSITE_SAME_TIME,
  RETURN_SAME_GROUP,
  RETURN_TIME_ORDER,
  returnIssues,
  returnSchema,
  routeSchema,
  routeUpdateSchema,
  type ReturnValues,
  type RouteUpdateValues,
  type RouteValues,
} from "@/lib/validation/route";

const ERRORS: Record<string, string> = {
  STOPS_REQUIRED: "יש להגדיר לפחות תחנת איסוף אחת ותחנת הורדה אחת.",
  ROUTE_NOT_FOUND: "המסלול לא נמצא.",
  RIDE_UNAVAILABLE: "הנסיעה בוטלה או לא מתקיימת בתאריך הזה.",
  RIDE_FULL: "אין מקומות פנויים בנסיעה הזו.",
  ALREADY_BOOKED: "הנוסעת כבר רשומה לנסיעה הזו.",
  OWN_RIDE: "אי אפשר להוסיף את עצמך כנוסעת.",
  INVALID_PASSENGER: "יש להזין שם וטלפון.",
  INVALID_STOP: "התחנה שנבחרה אינה חלק מהמסלול.",
  BOOKING_NOT_FOUND: "ההרשמה לא נמצאה.",
  ROUTE_LOCKED: "כבר נרשמו נוסעות — אפשר לערוך רק את ההערה ותחנות שאף אחת לא נרשמה אליהן.",
  STOP_IN_USE: "תחנה זו כבר תפוסה. רענני את הדף ונסי שוב.",
  STOP_NOT_FOUND: "אחת התחנות כבר לא קיימת במסלול. רענני את הדף ונסי שוב.",
  RIDE_CANCELLED: "הנסיעה בוטלה לתאריך הזה, ואי אפשר להחזיר אותה.",
  RIDE_DEPARTED: "הנסיעה כבר יצאה — אי אפשר לבטל.",
  RIDE_PAST: "הנסיעה כבר התקיימה ונשמרת בהיסטוריה — אי אפשר להסיר אותה.",
  // Return trips (0055). RETURN_TIME_ORDER here comes from editing one leg of a
  // pair, whose own time field is "שעת יציאה": it names both legs.
  RETURN_SAME_GROUP: `${RETURN_SAME_GROUP}.`,
  RETURN_TIME_ORDER: "נסיעת החזור צריכה לצאת אחרי נסיעת ההלוך. כדי לשנות את הסדר, בטלי קודם את הקישור.",
  ALREADY_PAIRED: "הנסיעה כבר מקושרת לנסיעה אחרת. כדי לקשר מחדש, בטלי קודם את הקישור הקיים.",
  CANNOT_LINK:"אפשר לקשר רק שתי נסיעות שלך מאותו סוג, בקבוצות נסיעה שונות, עם יום נסיעה משותף ובשעות שונות.",
};

const messageFor = (error: { message: string }) => messageForCode(error, ERRORS);

const rideRef = z.object({ routeId: z.uuid(), date: z.iso.date() });

// A route's details as save_route takes them.
const routeParams = (v: RouteValues) => ({
  group_id: v.groupId,
  kind: v.kind,
  weekdays: v.weekdays,
  ride_date: v.rideDate,
  out_time: v.outTime,
  seats: v.seats,
  price: v.price,
  notes: v.notes,
});
// A return leg's own details; its kind, days and date are the outbound's.
const returnParams = (v: ReturnValues) => ({
  group_id: v.groupId,
  out_time: v.outTime,
  seats: v.seats,
  price: v.price,
  notes: v.notes,
});
const stopParams = (stops: RouteValues["stops"]) =>
  stops.map((s) => ({ id: s.id, kind: s.kind, label: s.label, lat: s.lat, lng: s.lng }));

// An error about the return leg (RETURN_STOPS_REQUIRED) names the leg.
function returnMessageFor(error: { message: string }) {
  if (error.message.includes("RETURN_TIME_ORDER")) return `${RETURN_TIME_ORDER}.`;
  if (error.message.includes("RETURN_SAME_GROUP") || !error.message.includes("RETURN_")) return messageFor(error);
  return `בנסיעת החזור: ${messageFor({ message: error.message.replaceAll("RETURN_", "") })}`;
}

// Create a route with its stops (SRS §5.1), or with `routeId` save over one
// nobody has booked yet (0037_edit_unbooked_routes.sql). Once a passenger books
// it, only its note and the stops nobody chose change (updateRoute), or it's
// removed.
export async function saveRoute(values: RouteValues, routeId: string | null = null) {
  await requireUser();
  if (routeId !== null && !z.uuid().safeParse(routeId).success) return { error: ERRORS.ROUTE_NOT_FOUND };
  const parsed = routeSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_route", {
    p_route_id: routeId,
    p_route: routeParams(v),
    p_stops: stopParams(v.stops),
  });
  if (error) return { error: messageFor(error) };

  // A new route is published; an edited one only says its changes were saved.
  redirect(routeId ? "/routes?saved=edit" : "/routes?saved=1");
}

// A new ride with its return (spec §5.1): both are published together, or
// nothing is saved (save_route_pair, 0055).
export async function saveRoutePair(values: RouteValues, ret: ReturnValues) {
  await requireUser();
  const parsed = routeSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const parsedReturn = returnSchema.safeParse(ret);
  if (!parsedReturn.success) return { error: `בנסיעת החזור: ${firstIssue(parsedReturn.error)}` };
  const [issue] = returnIssues(parsed.data, parsedReturn.data, "pair");
  if (issue) return { error: `${issue.message}.` };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_route_pair", {
    p_out: routeParams(parsed.data),
    p_out_stops: stopParams(parsed.data.stops),
    p_return: returnParams(parsedReturn.data),
    p_return_stops: stopParams(parsedReturn.data.stops),
  });
  if (error) return { error: returnMessageFor(error) };

  redirect("/routes?saved=pair");
}

// The other direction for an existing route of hers (spec §5.5), linked to it.
// The existing route and its bookings don't change; the earlier of the two is
// the outbound (add_opposite_route, 0055).
export async function addOppositeRoute(routeId: string, ret: ReturnValues) {
  await requireUser();
  if (!z.uuid().safeParse(routeId).success) return { error: ERRORS.ROUTE_NOT_FOUND };
  const parsed = returnSchema.safeParse(ret);
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_opposite_route", {
    p_route_id: routeId,
    p_route: returnParams(parsed.data),
    p_stops: stopParams(parsed.data.stops),
  });
  if (error?.message.includes("RETURN_TIME_ORDER")) return { error: `${OPPOSITE_SAME_TIME}.` };
  if (error?.message.includes("RETURN_SAME_GROUP")) return { error: `${OPPOSITE_SAME_GROUP}.` };
  if (error) return { error: messageFor(error) };

  redirect("/routes?saved=opposite");
}

// "קישור לנסיעה קיימת" (spec §5.5a): links two of her standalone routes.
export async function linkRoutes(routeId: string, otherRouteId: string) {
  await requireUser();
  if (!z.uuid().safeParse(routeId).success || !z.uuid().safeParse(otherRouteId).success) {
    return { error: ERRORS.ROUTE_NOT_FOUND };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("link_routes", { p_route_id: routeId, p_other_route_id: otherRouteId });
  if (error) return { error: messageFor(error) };

  redirect("/routes?saved=linked");
}

// "ביטול הקישור" (spec §5.6): both legs stay published, each on its own.
export async function unlinkRoute(routeId: string) {
  await requireUser();
  if (!z.uuid().safeParse(routeId).success) return { error: ERRORS.ROUTE_NOT_FOUND };
  const supabase = await createClient();
  const { error } = await supabase.rpc("unlink_route", { p_route_id: routeId });
  if (error) return { error: messageFor(error) };

  redirect("/routes?saved=unlinked");
}

// The only changes a booked route takes: its note, and its stops — new ones
// added after the existing ones, and saved ones no booking uses renamed, moved
// or removed. The database keeps a stop a booking uses as it is
// (0028_editable_route_notes.sql, 0048_edit_unused_stops.sql).
export async function updateRoute(routeId: string, values: RouteUpdateValues) {
  await requireUser();
  if (!z.uuid().safeParse(routeId).success) return { error: ERRORS.ROUTE_NOT_FOUND };
  const parsed = routeUpdateSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_booked_route", {
    p_route_id: routeId,
    p_notes: parsed.data.notes,
    p_stops: parsed.data.stops.map((s) => ({ id: s.id, kind: s.kind, label: s.label, lat: s.lat, lng: s.lng })),
  });
  if (error) return { error: messageFor(error) };

  redirect("/routes?saved=edit");
}

// Stop offering a route, and with `withPartner` the other leg of its pair too
// (spec §5.7). Past bookings stay in passengers' history; upcoming ones are
// cancelled by the database (0018_cancel_off_schedule_bookings.sql). Removing
// one leg alone leaves the other as a standalone route (remove_route, 0055).
export async function archiveRoute(routeId: string, withPartner = false) {
  await requireUser();
  if (!z.uuid().safeParse(routeId).success || typeof withPartner !== "boolean") return { error: ERRORS.ROUTE_NOT_FOUND };

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_route", { p_route_id: routeId, p_with_partner: withPartner });
  if (error) return { error: messageFor(error) };

  refresh();
  return {};
}

// "Cancel ride for this date only" (SRS §6.1). Passengers see the ride as
// cancelled, and it can't be restored (0022_lock_routes.sql). The recurring
// schedule for other dates is untouched. `partnerRouteId`: the other leg of
// its pair, cancelled for the same date in the same statement (spec §5.8).
export async function cancelRideForDate(routeId: string, date: string, partnerRouteId: string | null = null) {
  await requireUser();
  if (!rideRef.safeParse({ routeId, date }).success) return { error: ERRORS.ROUTE_NOT_FOUND };
  if (partnerRouteId !== null && !z.uuid().safeParse(partnerRouteId).success) return { error: ERRORS.ROUTE_NOT_FOUND };

  const supabase = await createClient();
  const routeIds = partnerRouteId ? [routeId, partnerRouteId] : [routeId];
  const { error } = await supabase
    .from("ride_exceptions")
    .upsert(routeIds.map((id) => ({ route_id: id, ride_date: date, cancelled: true })), { onConflict: "route_id,ride_date" });
  if (error) return { error: messageFor(error) };

  refresh();
  return {};
}

// Add a passenger to a ride by hand. The booking keeps her name and phone and
// isn't linked to any user account (supabase/migrations/0013). A phone that
// already holds a guest seat on this ride is replaced only with `replace`;
// without it the answer is `existingGuest`, her name, so the driver can be
// asked first (0029_confirm_guest_replace.sql).
export async function addPassenger(routeId: string, date: string, values: AddPassengerValues, replace = false) {
  await requireUser();
  if (!rideRef.safeParse({ routeId, date }).success) return { error: ERRORS.ROUTE_NOT_FOUND };
  const parsed = addPassengerSchema.safeParse(values);
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_passenger", {
    p_route_id: routeId,
    p_date: date,
    p_name: v.name,
    p_phone: v.phone,
    p_pickup_stop_id: v.pickupStopId,
    p_dropoff_stop_id: v.dropoffStopId,
    p_replace: replace,
  });
  if (error?.message.includes("GUEST_EXISTS")) return { existingGuest: error.details ?? "" };
  if (error) return { error: messageFor(error) };

  refresh();
  return {};
}

// Take a passenger the driver added off the ride.
export async function removePassenger(bookingId: string) {
  await requireUser();
  if (!z.uuid().safeParse(bookingId).success) return { error: ERRORS.BOOKING_NOT_FOUND };

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_passenger", { p_booking_id: bookingId });
  if (error) return { error: messageFor(error) };

  refresh();
  return {};
}
