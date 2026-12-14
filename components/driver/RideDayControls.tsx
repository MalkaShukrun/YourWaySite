"use client";

import { useState } from "react";
import { cancelRideForDate } from "@/app/(app)/(driver)/actions";
import { ConfirmAction, type ConfirmItem } from "@/components/ui/ConfirmAction";
import { PASSENGERS_WARNING } from "@/components/driver/ArchiveRouteButton";

type RideRef = { routeId: string; date: string };

// "Cancel ride for this date only" (SRS §6.1, docs/CANCELLATION-SPEC.md #4).
// Passengers see it as cancelled, so it asks first, naming the ride (`item`),
// and can't be undone; the card is then marked cancelled in its place. A leg
// of a return trip whose partner runs that day offers to cancel the partner
// too, unchecked: `partner.label` names it ("נסיעת החזור"). The pop-up says to
// tell the passengers only when some are booked on what would be cancelled:
// `booked` and `partner.booked` are that day's passengers of each leg.
export function CancelForDateButton({
  routeId,
  date,
  item,
  booked,
  partner,
}: RideRef & { item: ConfirmItem; booked: number; partner?: { routeId: string; label: string; booked: number } }) {
  const [withPartner, setWithPartner] = useState(false);
  const passengers = booked + (partner && withPartner ? partner.booked : 0);

  return (
    <ConfirmAction
      verb="cancel"
      label="ביטול הנסיעה לתאריך זה בלבד"
      question="לבטל את הנסיעה בתאריך זה?"
      item={item}
      note="אי אפשר להחזיר אותה."
      warning={passengers > 0 && PASSENGERS_WARNING}
      checkbox={partner && { label: `לבטל גם את ${partner.label} באותו יום`, checked: withPartner, onChange: setWithPartner }}
      onClose={() => setWithPartner(false)}
      onConfirm={() => cancelRideForDate(routeId, date, partner && withPartner ? partner.routeId : null)}
      success="הנסיעה בוטלה לתאריך זה"
    />
  );
}
