// Driver Hub types — safe to import from Client Components.
import type { Leg, RideKind, Stop } from "@/lib/rides/types";

export type DriverRide = {
  route_id: string;
  kind: RideKind;
  origin: string;
  destination: string;
  out_time: string;
  seats: number;
  price: number;
  cancelled: boolean;
  booked: number;
  leg: Leg | null;
  pair_id: string | null;
  // The partner leg on this date; null for a standalone route.
  partner_route_id: string | null;
  partner_time: string | null;
  // It runs that date and can still be cancelled with this one.
  partner_cancellable: boolean | null;
};

export type DriverPassenger = {
  booking_id: string;
  route_id: string;
  passenger_id: string | null; // null for passengers the driver added
  passenger_name: string;
  passenger_phone: string | null;
  passenger_email: string | null; // null for passengers the driver added
  added_by_driver: boolean;
  pickup_stop_id: string;
  pickup_label: string;
  pickup_position: number;
  dropoff_stop_id: string;
  dropoff_label: string;
  dropoff_position: number;
};

export type DriverRoute = {
  id: string;
  kind: RideKind;
  group_id: string;
  weekdays: number[];
  ride_date: string | null;
  out_time: string;
  // A one-time ride the driver cancelled for its date ("cancel for this date only").
  ride_cancelled: boolean;
  seats: number;
  price: number;
  notes: string | null;
  origin: string;
  destination: string;
  // Return trips (0055): the pair it belongs to and which leg it is; null when standalone.
  pair_id: string | null;
  leg: Leg | null;
};

// `has_bookings`: a passenger has booked it, on some date — its details are then fixed.
// `stops_in_use`: the ids of its stops a booking uses — those stay as they are.
// `partner_id`: the other leg of its pair, if it has one.
export type EditableRoute = DriverRoute & { stops: Stop[]; has_bookings: boolean; stops_in_use: string[]; partner_id: string | null };
