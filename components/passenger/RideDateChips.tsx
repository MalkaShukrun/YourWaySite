import Link from "next/link";
import { formatRideDate, formatShortRideDate } from "@/lib/utils/dates";
import type { RideSummary } from "@/lib/rides/types";

// A route's dates on its search card (a single one for a one-time ride), each linking to its
// booking page. A full date can't be picked. Screen readers also hear the full date; the
// visible text stays part of the name, so voice control finds the chip by what it shows.
export function RideDateChips({ rides }: { rides: RideSummary[] }) {
  return (
    <div className="trip-dates">
      {rides.map((ride) => {
        const label = formatShortRideDate(ride.ride_date);
        const fullDate = <span className="sr-only"> ({formatRideDate(ride.ride_date)})</span>;

        if (ride.seats_left <= 0) {
          return (
            <span key={ride.ride_date} className="is-full">
              {label}{fullDate}<small>מלאה</small>
            </span>
          );
        }
        return (
          <Link key={ride.ride_date} href={`/ride/${ride.route_id}?date=${ride.ride_date}`}>
            {label}{fullDate}<small>{ride.seats_left} פנויים</small>
          </Link>
        );
      })}
    </div>
  );
}
