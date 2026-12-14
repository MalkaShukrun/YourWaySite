"use client";

import { useState } from "react";
import { cancelBooking } from "@/app/(app)/(passenger)/actions";
import { ConfirmAction, type ConfirmItem } from "@/components/ui/ConfirmAction";

// "ביטול ההרשמה" (SRS §6.2, docs/CANCELLATION-SPEC.md #1), until the ride
// leaves: asks first, naming the ride (`item`), then frees the seat; the ride
// isn't charged. A leg of a return trip whose other leg she's also booked on
// that day offers that one too, unchecked (spec §6.3): `otherLegName` names it ("החזור").
export function CancelBookingButton({
  bookingId,
  item,
  partner,
}: {
  bookingId: string;
  item: ConfirmItem;
  partner?: { bookingId: string; otherLegName: string };
}) {
  const [withPartner, setWithPartner] = useState(false);

  return (
    <ConfirmAction
      verb="cancel"
      label="ביטול ההרשמה"
      question="לבטל את ההרשמה?"
      item={item}
      note="המקום שלך יתפנה לנוסעות אחרות."
      checkbox={partner && { label: `לבטל גם את ההרשמה לנסיעת ה${partner.otherLegName} באותו יום`, checked: withPartner, onChange: setWithPartner }}
      onClose={() => setWithPartner(false)}
      // On success the action moves to /my-rides?cancelled=1 (or =partial when
      // only this leg went), which shows the notice.
      onConfirm={() => cancelBooking(bookingId, partner && withPartner ? partner.bookingId : null)}
    />
  );
}
