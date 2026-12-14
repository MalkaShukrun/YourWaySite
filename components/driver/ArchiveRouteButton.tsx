"use client";

import { useState } from "react";
import { archiveRoute } from "@/app/(app)/(driver)/actions";
import { ConfirmAction, type ConfirmItem } from "@/components/ui/ConfirmAction";

// The warning in "ביטול הנסיעה לתאריך זה בלבד" and "הסרת המסלול", shown only
// when passengers are booked on what would be cancelled or removed
// (docs/CANCELLATION-SPEC.md #4, #6).
export const PASSENGERS_WARNING = "יש נוסעות רשומות. עדכני אותן על השינוי.";

// "הסרת המסלול" (docs/CANCELLATION-SPEC.md #6): asks in a pop-up naming the
// route (`item`), then stops offering the route. A leg of a return trip offers
// to remove its partner too, unchecked: `partnerLabel` names it ("נסיעת
// החזור"); none when it can't be removed. The pop-up says to tell the
// passengers only when some are booked on what would be removed: `booked` and
// `partnerBooked` are the upcoming bookings of each.
export function ArchiveRouteButton({
  routeId,
  item,
  partnerLabel,
  booked,
  partnerBooked,
}: {
  routeId: string;
  item: ConfirmItem;
  partnerLabel?: string;
  booked: number;
  partnerBooked: number;
}) {
  const [withPartner, setWithPartner] = useState(false);
  const both = Boolean(partnerLabel) && withPartner;
  const passengers = booked + (both ? partnerBooked : 0);

  return (
    <ConfirmAction
      verb="remove"
      label="הסרת המסלול"
      question="להסיר את המסלול?"
      item={item}
      note="אי אפשר להחזיר אותו."
      warning={passengers > 0 && PASSENGERS_WARNING}
      checkbox={partnerLabel ? { label: `להסיר גם את ${partnerLabel}`, checked: withPartner, onChange: setWithPartner } : undefined}
      onClose={() => setWithPartner(false)}
      onConfirm={() => archiveRoute(routeId, both)}
      success={both ? "המסלולים הוסרו" : "המסלול הוסר"}
    />
  );
}
