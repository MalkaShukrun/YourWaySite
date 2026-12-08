"use client";

import { useState, useTransition } from "react";
import { cancelBooking } from "@/app/(app)/(passenger)/actions";
import { Toast } from "@/components/ui/Toast";

// One-click cancellation (SRS §6.2), until the ride leaves. The seat frees up
// right away, and the ride isn't charged. A leg of a return trip whose other
// leg she's also booked on that day asks which to cancel: this leg only, or
// both (docs/RETURN-TRIP-SPEC.md §6.3). `legName` is this leg's ("הלוך").
export function CancelBookingButton({ bookingId, partner }: { bookingId: string; partner?: { bookingId: string; legName: string } }) {
  const [pending, startTransition] = useTransition();
  const [choosing, setChoosing] = useState(false);
  const [message, setMessage] = useState("");

  const cancel = (partnerBookingId: string | null = null) =>
    startTransition(async () => {
      // On success the action moves to /my-rides?cancelled=1 (or =partial when only
      // this leg of "ביטול הלוך וחזור" went), which shows the notice.
      const result = await cancelBooking(bookingId, partnerBookingId);
      if (result?.error) setMessage(result.error);
    });

  if (partner && choosing) {
    return (
      <span className="confirm-inline">
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => cancel()}>
          ביטול ה{partner.legName} בלבד
        </button>
        <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => cancel(partner.bookingId)}>
          {pending ? "מבטל…" : "ביטול הלוך וחזור"}
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => setChoosing(false)}>חזרה</button>
        <Toast message={message} />
      </span>
    );
  }
  return (
    <>
      <button className="btn btn-ghost" onClick={() => (partner ? setChoosing(true) : cancel())} disabled={pending}>
        {pending ? "מבטל…" : "ביטול"}
      </button>
      <Toast message={message} />
    </>
  );
}
