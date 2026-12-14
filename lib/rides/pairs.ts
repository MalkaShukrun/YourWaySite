// Booking both legs of a return trip (docs/RETURN-TRIP-SPEC.md §6) — safe to
// import from Client Components.
import type { MyBooking, Stop } from "@/lib/rides/types";

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

// The partner's stop to preselect (§6.2): the one named as the stop she picked
// on this leg the other way round — her drop-off here is her pickup there, and
// her pickup here her drop-off there — otherwise the first of its kind.
export function matchingStopId(partnerStops: Stop[], kind: Stop["kind"], label: string | undefined) {
  const ofKind = partnerStops.filter((s) => s.kind === kind);
  return (label !== undefined && ofKind.find((s) => sameName(s.label, label))?.id) || ofKind[0]?.id || "";
}

// Her booking on the other leg of the same pair, on the same date, still
// active and not cancelled by the driver — the one cancelling a booking also
// cancels (§6.3).
export function partnerBooking(booking: MyBooking, bookings: MyBooking[]) {
  if (!booking.pair_id) return undefined;
  return bookings.find(
    (b) =>
      b.pair_id === booking.pair_id &&
      b.route_id !== booking.route_id &&
      b.ride_date === booking.ride_date &&
      b.status === "active" &&
      !b.ride_cancelled,
  );
}
