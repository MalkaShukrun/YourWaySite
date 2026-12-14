"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { messageForCode } from "@/lib/utils/action-errors";
import { formatShortRideDate } from "@/lib/utils/dates";
import { TIME_PATTERN } from "@/lib/validation/patterns";
import { placePicksFrom } from "@/lib/rides/search";
import { asRecentSearch, pgTextArray } from "@/lib/rides/recentSearches";
import { BOOKING_ERRORS, bookingErrorCode } from "@/lib/rides/booking-messages";
import { legLabel } from "@/lib/driver/pairs";

const ERRORS = BOOKING_ERRORS;

const messageFor = (error: { message: string }) => messageForCode(error, ERRORS);

// The 7-day search window holds at most 6 ride days (no rides on Saturday).
const datesSchema = z.array(z.iso.date()).min(1).max(6);

const bookingSchema = z.object({
  routeId: z.uuid(),
  dates: datesSchema,
  pickupStopId: z.uuid(),
  dropoffStopId: z.uuid(),
  // The other leg of a return trip, on the dates it can be booked too
  // (docs/RETURN-TRIP-SPEC.md §6.2); its leg names it in the results.
  partner: z
    .object({
      routeId: z.uuid(),
      leg: z.enum(["out", "return"]),
      dates: datesSchema,
      pickupStopId: z.uuid(),
      dropoffStopId: z.uuid(),
    })
    .optional(),
});

// Books the same stops on each chosen date of the route, and with `partner`
// the other leg of a return trip on its dates too — each booking on its own,
// so a full return never stops the outbound [Q5]. When only some go through,
// the others are listed with their date, leg and reason; the rest stay booked.
export async function bookRide(input: z.infer<typeof bookingSchema>) {
  await requireUser();
  const parsed = bookingSchema.safeParse(input);
  if (!parsed.success) return { error: ERRORS.INVALID_STOP };

  const { routeId, pickupStopId, dropoffStopId, partner } = parsed.data;
  const dates = [...new Set(parsed.data.dates)].sort();
  const partnerDates = new Set(partner?.dates.filter((d) => dates.includes(d)));
  type Booking = { date: string; routeId: string; pickup: string; dropoff: string; leg?: "out" | "return" };
  const bookings: Booking[] = dates.flatMap((date) => [
    { date, routeId, pickup: pickupStopId, dropoff: dropoffStopId, leg: partner && (partner.leg === "out" ? "return" : "out") },
    ...(partner && partnerDates.has(date)
      ? [{ date, routeId: partner.routeId, pickup: partner.pickupStopId, dropoff: partner.dropoffStopId, leg: partner.leg }]
      : []),
  ]);

  const supabase = await createClient();
  const failures: (Booking & { message: string })[] = [];
  for (const booking of bookings) {
    const { error } = await supabase.rpc("book_ride", {
      p_route_id: booking.routeId,
      p_date: booking.date,
      p_pickup_stop_id: booking.pickup,
      p_dropoff_stop_id: booking.dropoff,
    });
    if (error) failures.push({ ...booking, message: messageFor(error) });
  }

  // One booking keeps "הנסיעה נוספה"; more say "הנסיעות נוספו".
  if (failures.length === 0) redirect(`/my-rides?booked=${bookings.length > 1 ? "many" : "1"}`);
  if (bookings.length === 1) return { error: failures[0].message };

  const booked = bookings.length - failures.length;
  if (booked > 0) refresh();
  const name = (f: Booking) => `${formatShortRideDate(f.date)}${f.leg && partnerDates.size ? ` ${legLabel(f.leg)}` : ""}`;
  const details = failures.map((f) => `${name(f)} — ${f.message}`).join(" ");
  const of = partnerDates.size ? `${booked} מתוך ${bookings.length} נסיעות` : `${booked} מתוך ${bookings.length} הימים`;
  return { error: booked > 0 ? `נרשמת ל־${of}. לא נרשמת ל: ${details}` : details };
}

// Cancels the passenger's own booking until the ride leaves (SRS §6.2). The
// notice is shown by the page: the cancelled ride's row, and anything in it,
// is gone once the list reloads.
// With `partnerBookingId`, her booking on the other leg of the same return trip
// that day goes too (the confirmation's "לבטל גם את ההרשמה…" checkbox, docs/RETURN-TRIP-SPEC.md §6.3) — each
// cancelled on its own, as two cancellations. When only the first goes, the page
// says why the second didn't (`?cancelled=partial&reason=CODE`): the row she
// clicked is gone by then, and a message shown inside it would go with it.
export async function cancelBooking(bookingId: string, partnerBookingId: string | null = null) {
  await requireUser();
  if (!z.uuid().safeParse(bookingId).success) return { error: ERRORS.BOOKING_NOT_FOUND };
  if (partnerBookingId !== null && !z.uuid().safeParse(partnerBookingId).success) return { error: ERRORS.BOOKING_NOT_FOUND };

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_booking", { p_booking_id: bookingId });
  if (error) return { error: messageFor(error) };
  if (partnerBookingId) {
    const { error: partnerError } = await supabase.rpc("cancel_booking", { p_booking_id: partnerBookingId });
    if (partnerError) redirect(`/my-rides?cancelled=partial&reason=${bookingErrorCode(partnerError)}`);
  }

  redirect("/my-rides?cancelled=1");
}

// The personal "Paid / Unpaid" toggle (SRS §4.3).
export async function setBookingPaid(bookingId: string, isPaid: boolean) {
  await requireUser();
  if (!z.uuid().safeParse(bookingId).success || !z.boolean().safeParse(isPaid).success) {
    return { error: ERRORS.BOOKING_NOT_FOUND };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("bookings").update({ is_paid: isPaid }).eq("id", bookingId);
  if (error) return { error: messageFor(error) };

  refresh();
  return {};
}

// ─── Recent searches (search_history, 0050) ─────────────────────────────────

const timeSchema = z.string().regex(TIME_PATTERN);
const picksSchema = z.array(z.string().max(60)).max(30).refine((picks) => picks.length === 0 || placePicksFrom(picks)?.length === new Set(picks).size);
const recentSearchSchema = z.object({
  origins: picksSchema,
  destinations: picksSchema,
  date: z.iso.date().optional(),
  from: timeSchema.optional(),
  to: timeSchema.optional(),
  kind: z.enum(["recurring", "one_time"]).optional(),
});

// Keeps the search she just ran ("חיפוש", or smart search's arrow): its
// filters, never smart search's text. record_search moves the same filters
// up, skips a past date, and keeps her 4 latest. A failed save never stops
// the search itself, so it says nothing.
export async function saveRecentSearch(input: z.infer<typeof recentSearchSchema>) {
  await requireUser();
  const parsed = recentSearchSchema.safeParse(input);
  if (!parsed.success) return;
  const s = asRecentSearch(parsed.data);
  const supabase = await createClient();
  await supabase.rpc("record_search", {
    p_origins: s.origins,
    p_destinations: s.destinations,
    p_date: s.date ?? null,
    p_from: s.from ?? null,
    p_to: s.to ?? null,
    p_kind: s.kind ?? null,
  });
}

// ─── Ride alerts (ride_alerts, 0051) ─────────────────────────────────────────

const ALERT_ERRORS: Record<string, string> = {
  ALERT_LIMIT: "הגעת למגבלה של 3 התראות פעילות — בטלי התראה קיימת כדי להוסיף חדשה.",
  ALERT_DUPLICATE: "כבר יש לך התראה עם אותם מקומות, תאריכים ושעות.",
  INVALID_ALERT: "יש לבחור מקום יציאה, יעד ותאריכים תקינים.",
  ALERT_NOT_FOUND: "ההתראה לא נמצאה — ייתכן שבוטלה או שפג תוקפה.",
};

const alertSchema = z
  .object({
    origins: picksSchema.refine((picks) => picks.length > 0),
    destinations: picksSchema.refine((picks) => picks.length > 0),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
    fromTime: timeSchema.optional(),
    untilTime: timeSchema.optional(),
  })
  .refine((a) => !a.startDate || !a.endDate || a.startDate <= a.endDate);

// The alert's fields as create_ride_alert and update_ride_alert take them.
const alertParams = (a: z.infer<typeof alertSchema>) => ({
  p_origins: a.origins,
  p_destinations: a.destinations,
  p_start_date: a.startDate ?? null,
  p_end_date: a.endDate ?? null,
  p_from_time: a.fromTime ?? null,
  p_until_time: a.untilTime ?? null,
});

// "עדכנו אותי": saves an alert from the form on the search page.
// The database checks the limit of 3, duplicates and past dates. A time range
// may cross midnight, so "from" after "until" is kept as it is.
export async function createRideAlert(input: z.infer<typeof alertSchema>) {
  await requireUser();
  const parsed = alertSchema.safeParse(input);
  if (!parsed.success) return { error: ALERT_ERRORS.INVALID_ALERT };

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_ride_alert", alertParams(parsed.data));
  if (error) return { error: messageForCode(error, ALERT_ERRORS) };
  return {};
}

// "עריכה" on one of her alerts in "ההתראות שלי" (/alerts): the same form and
// checks as saving one, but not the limit (update_ride_alert, 0053).
export async function updateRideAlert(alertId: string, input: z.infer<typeof alertSchema>) {
  await requireUser();
  if (!z.uuid().safeParse(alertId).success) return { error: ALERT_ERRORS.ALERT_NOT_FOUND };
  const parsed = alertSchema.safeParse(input);
  if (!parsed.success) return { error: ALERT_ERRORS.INVALID_ALERT };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_ride_alert", { p_alert_id: alertId, ...alertParams(parsed.data) });
  if (error) return { error: messageForCode(error, ALERT_ERRORS) };

  refresh();
  return {};
}

// "ביטול ההתראה" on one of her alerts in "ההתראות שלי" (/alerts). Her own only (the table's rules).
export async function cancelRideAlert(alertId: string) {
  await requireUser();
  if (!z.uuid().safeParse(alertId).success) return { error: "ההתראה לא נמצאה." };

  const supabase = await createClient();
  const { error } = await supabase.from("ride_alerts").delete().eq("id", alertId);
  if (error) return { error: messageForCode(error, {}) };

  redirect("/alerts?cancelled=1");
}

// The ✕ beside one of her recent searches: deletes that search only, the row
// with exactly these filters (her own only: the table's rules). The places
// match as sets, since record_search keeps them in the database's own order,
// and are quoted (pgTextArray). Like saving, a failure says nothing: the list
// has dropped it already.
export async function forgetRecentSearch(input: z.infer<typeof recentSearchSchema>) {
  const user = await requireUser();
  const parsed = recentSearchSchema.safeParse(input);
  if (!parsed.success) return;
  const s = asRecentSearch(parsed.data);
  const [origins, destinations] = [pgTextArray(s.origins), pgTextArray(s.destinations)];
  const supabase = await createClient();
  let query = supabase
    .from("search_history")
    .delete()
    .eq("user_id", user.id)
    .contains("origins", origins)
    .containedBy("origins", origins)
    .contains("destinations", destinations)
    .containedBy("destinations", destinations);
  query = s.date ? query.eq("ride_date", s.date) : query.is("ride_date", null);
  query = s.from ? query.eq("depart_from", s.from) : query.is("depart_from", null);
  query = s.to ? query.eq("depart_to", s.to) : query.is("depart_to", null);
  query = s.kind ? query.eq("kind", s.kind) : query.is("kind", null);
  await query;
}
