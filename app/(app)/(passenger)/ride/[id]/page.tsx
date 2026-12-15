import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Car, MessageSquareText, Phone, Users } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { formatRideDate, formatTime, isIsoDate } from "@/lib/utils/dates";
import { getMyBookings, getRide, getRouteDates, getRouteStops } from "@/lib/rides/data";
import { avatarColorFor, initialsOf, kindLabel, seatsText } from "@/lib/utils/format";
import { legLabel } from "@/lib/driver/pairs";
import { BookingForm, type PartnerStatus } from "@/components/passenger/BookingForm";
import { BackToSearchLink } from "@/components/passenger/BackToSearchLink";
import { carIconProps, iconProps } from "@/components/ui/icon";
import { PlaceName } from "@/components/ui/PlaceName";
import { isUuid } from "@/lib/validation/patterns";

export const metadata: Metadata = { title: "פרטי נסיעה" };

// Ride details & booking (SRS §4.2).
export default function RidePage({ params, searchParams }: PageProps<"/ride/[id]">) {
  return (
    <main className="page-content">
      <BackToSearchLink className="back-link">
        <ArrowLeft {...iconProps} size={17} /> חזרה לכל הנסיעות
      </BackToSearchLink>
      <Suspense fallback={<div className="detail-layout" aria-busy="true" />}>
        <RideDetailsView params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function RideDetailsView({ params, searchParams }: PageProps<"/ride/[id]">) {
  const user = await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const date = query.date;
  if (!isUuid(id) || !isIsoDate(date)) notFound();

  const [result, bookings] = await Promise.all([getRide(id, date), getMyBookings()]);
  if (!result) notFound();
  const { ride, stops } = result;
  const partnerId = ride.partner_route_id;
  // Only a leg of a return trip needs its partner's dates and stops; one search serves both legs.
  const [routeDates, partnerStops] = await Promise.all([
    partnerId ? getRouteDates(id, partnerId) : getRouteDates(id),
    partnerId ? getRouteStops(partnerId) : [],
  ]);
  const dates = routeDates.filter((d) => d.route_id === id);
  const partnerDays = routeDates.filter((d) => d.route_id === partnerId);
  const bookedOn = (routeId: string) => bookings.filter((b) => b.route_id === routeId && b.status === "active").map((b) => b.ride_date);
  const bookedDates = bookedOn(id);

  // The other leg of a return trip, on each date shown (docs/RETURN-TRIP-SPEC.md §6.2):
  // from the search for a recurring ride's dates, from get_ride for a single date.
  // Its time too, which can differ from one date to another.
  const partnerDates = (() => {
    if (!partnerId || !ride.partner_leg) return null;
    const partnerBooked = bookedOn(partnerId);
    const status: Record<string, PartnerStatus> = {};
    const times: Record<string, string> = {};
    if (dates.length > 1) {
      for (const day of dates) {
        const partnerDay = partnerDays.find((d) => d.ride_date === day.ride_date);
        status[day.ride_date] = partnerBooked.includes(day.ride_date) ? "booked" : !partnerDay ? "none" : partnerDay.seats_left <= 0 ? "full" : "open";
        if (partnerDay) times[day.ride_date] = partnerDay.out_time;
      }
    } else {
      status[date] = ride.partner_my_booking_id ? "booked" : !ride.partner_available ? "none" : (ride.partner_seats_left ?? 0) <= 0 ? "full" : "open";
      if (ride.partner_time) times[date] = ride.partner_time;
    }
    return { status, times };
  })();
  // Whenever the ride has a return trip: every date tile says how it stands that day.
  const partner = partnerDates
    ? {
        routeId: partnerId!,
        leg: ride.partner_leg!,
        price: ride.partner_price ?? 0,
        stops: partnerStops,
        ...partnerDates,
      }
    : null;

  const full = ride.seats_left <= 0;
  // The driver can open her own ride to see it as passengers do, but not book it.
  const ownRide = ride.driver_id === user.id;
  const blockedReason = ownRide ? "זו הנסיעה שלך" : !ride.is_available ? "הנסיעה אינה זמינה" : full ? "הנסיעה מלאה" : null;
  const vehicle = [ride.vehicle_model, ride.vehicle_color].filter(Boolean).join(" ");

  return (
    <div className="detail-layout">
      <div className="detail-main">
        <BookingForm
          routeId={ride.route_id}
          date={ride.ride_date}
          price={ride.price}
          stops={stops}
          canBook={!blockedReason}
          blockedReason={blockedReason}
          alreadyBooked={Boolean(ride.my_booking_id)}
          ownRide={ownRide}
          days={dates}
          bookedDates={bookedDates}
          partner={partner}
        />
      </div>
      <aside className="detail-side">
        <section className="driver-contact-card driver-info-card">
          <div className={`avatar avatar-${avatarColorFor(ride.driver_id)}`}>{initialsOf(ride.driver_name)}</div>
          <div><span>פרטי הנהגת</span><strong>{ride.driver_name}</strong></div>
          {/* The database sends contact details only to booked passengers. */}
          <div className="driver-contact-links">
            {ride.driver_email ? (
              <>
                {ride.driver_phone && (
                  <a href={`tel:${ride.driver_phone}`}><Phone {...iconProps} size={16} />{ride.driver_phone}</a>
                )}
                <a href={`mailto:${ride.driver_email}`}>{ride.driver_email}</a>
              </>
            ) : (
              <small>פרטי הקשר יוצגו אחרי ההרשמה.</small>
            )}
          </div>
        </section>
        <section className="panel detail-hero">
          <div className="trip-top detail-summary-top">
            <div className="ride-summary-title">
              <strong>פרטי הנסיעה</strong>
              <span className="trip-tags">
                <span className={`trip-type ${ride.kind === "one_time" ? "special" : ""}`}>נסיעה {kindLabel(ride.kind)}</span>
                {ride.leg && ride.partner_route_id && <span className="trip-type leg">{legLabel(ride.leg)}</span>}
              </span>
            </div>
            {vehicle && (
              <div className="vehicle-chip">
                <Car {...carIconProps} size={20} />
                <div><span>הרכב</span><strong>{vehicle}</strong></div>
              </div>
            )}
          </div>
          <div className="detail-route">
            <div><span>יציאה</span><h1><PlaceName name={ride.origin} /></h1><small>{formatTime(ride.out_time)}</small></div>
            <div className="detail-route-line"><i></i><Car {...carIconProps} size={20} /><i></i></div>
            <div>
              <span>יעד</span><h1><PlaceName name={ride.destination} /></h1>
            </div>
          </div>
          <div className="detail-meta">
            <span><CalendarDays {...iconProps} size={20} /> {formatRideDate(ride.ride_date)}</span>
            <span><Users {...iconProps} size={20} /> {full ? "הנסיעה מלאה" : seatsText(ride.seats_left)}</span>
          </div>
          {ride.notes && (
            <p className="trip-notes detail-notes"><MessageSquareText {...iconProps} size={18} /><span>{ride.notes}</span></p>
          )}
        </section>
      </aside>
    </div>
  );
}
