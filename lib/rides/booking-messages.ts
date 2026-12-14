import { messageForCode } from "@/lib/utils/action-errors";

// Booking and cancellation messages, by the code the database raises. Shared by
// the passenger's Server Actions and "הנסיעות שלי", which shows a cancellation's
// outcome after the action redirects there.
export const BOOKING_ERRORS: Record<string, string> = {
  RIDE_FULL: "הנסיעה התמלאה — אין יותר מקומות פנויים.",
  ALREADY_BOOKED: "את כבר רשומה לנסיעה הזו.",
  RIDE_UNAVAILABLE: "הנסיעה אינה זמינה יותר (בוטלה או שכבר יצאה).",
  INVALID_STOP: "יש לבחור תחנת איסוף ותחנת הורדה מהרשימה.",
  OWN_RIDE: "אי אפשר להירשם לנסיעה שאת נוהגת בה.",
  BOOKING_NOT_FOUND: "ההרשמה לא נמצאה או שכבר בוטלה.",
  RIDE_DEPARTED: "הנסיעה כבר יצאה — אי אפשר לבטל.",
};

// The code in a database error, as the URL carries it; "" when it isn't one of ours.
export function bookingErrorCode(error: { message: string }) {
  return Object.keys(BOOKING_ERRORS).find((code) => error.message.includes(code)) ?? "";
}

// The notice on "הנסיעות שלי" after a cancellation (`?cancelled=`). "partial":
// of cancelling both legs of a return trip, the first booking was cancelled and the second wasn't,
// for `reason` (a code). The page shows it, since the cancelled row — and
// anything shown inside it — is gone once the list reloads (spec §6.3).
export function cancelNotice(cancelled: unknown, reason: unknown) {
  if (cancelled === "1") return "ההרשמה בוטלה";
  if (cancelled !== "partial") return "";
  const why = messageForCode({ message: typeof reason === "string" ? reason : "" }, BOOKING_ERRORS);
  return `ההרשמה לנסיעה אחת בוטלה, אבל ההרשמה לנסיעה השנייה לא בוטלה: ${why}`;
}
