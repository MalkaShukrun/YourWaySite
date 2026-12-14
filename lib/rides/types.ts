// Ride types — safe to import from Client Components.

export type RideKind = "recurring" | "one_time";

// Which leg of a return trip a route is (0055): the outbound ("הלוך", the
// earlier) or the return ("חזור"). Null for a standalone route.
export type Leg = "out" | "return";

// A group with its two places (0040): each end's city and place, so the
// search can find it by either.
export type RideGroup = {
  id: string;
  origin: string;
  destination: string;
  origin_city: string;
  origin_place_id: string;
  destination_city: string;
  destination_place_id: string;
};

export type RideSummary = {
  route_id: string;
  ride_date: string;
  kind: RideKind;
  driver_id: string;
  driver_name: string;
  origin: string;
  destination: string;
  out_time: string;
  seats: number;
  seats_left: number;
  price: number;
  // The driver's free-text note; null = none.
  notes: string | null;
  leg: Leg | null;
  // Shared by the two legs of a return trip (0056); null for a standalone route.
  pair_id: string | null;
  // The partner leg's time on this date ("HH:MM:SS"); null when the route is
  // standalone or the partner isn't available that date.
  partner_time: string | null;
};

// The driver's phone and email are null unless the user is booked on the ride.
// get_ride names the partner itself, so it has no pair_id.
export type RideDetails = Omit<RideSummary, "pair_id"> & {
  driver_phone: string | null;
  driver_email: string | null;
  vehicle_model: string | null;
  vehicle_color: string | null;
  is_available: boolean;
  my_booking_id: string | null;
  // The partner leg on this date; all null for a standalone route.
  partner_route_id: string | null;
  partner_leg: Leg | null;
  partner_origin: string | null;
  partner_destination: string | null;
  partner_time: string | null;
  partner_seats_left: number | null;
  partner_price: number | null;
  // Runs that date, not cancelled, not departed, its group visible.
  partner_available: boolean | null;
  partner_my_booking_id: string | null;
};

// lat/lng are null when the driver didn't mark the stop on the map.
export type Stop = { id: string; kind: "pickup" | "dropoff"; label: string; lat: number | null; lng: number | null };

// Marking a stop on the map is optional; stops without a location aren't drawn.
export function isPlaced<T extends { lat: number | null; lng: number | null }>(stop: T): stop is T & { lat: number; lng: number } {
  return stop.lat !== null && stop.lng !== null;
}

// A passenger's ride alert (0051): the places picked at each end, as search
// keeps them ("city:<name>" or a place id), and the ranges she set; null = not set.
export type RideAlert = {
  id: string;
  origins: string[];
  destinations: string[];
  start_date: string | null;
  end_date: string | null;
  from_time: string | null; // "HH:MM:SS"
  until_time: string | null;
  expires_at: string;
};

// She has at most this many at a time (create_ride_alert, 0051).
export const MAX_RIDE_ALERTS = 3;

type BookingStatus = "active" | "cancelled";

export type MyBooking = {
  booking_id: string;
  route_id: string;
  ride_date: string;
  status: BookingStatus;
  is_paid: boolean;
  ride_cancelled: boolean;
  kind: RideKind;
  origin: string;
  destination: string;
  out_time: string;
  departure_at: string;
  price: number;
  pickup_label: string;
  dropoff_label: string;
  driver_id: string;
  driver_name: string;
  // Null for a booking cancelled in time.
  driver_phone: string | null;
  driver_email: string | null;
  leg: Leg | null;
  pair_id: string | null;
};

