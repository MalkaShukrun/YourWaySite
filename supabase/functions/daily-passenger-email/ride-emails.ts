// Emails about a member's own rides (spec A7), from claim_ride_emails
// (0043_ride_emails.sql). Plain TypeScript with no Deno APIs, so the unit tests
// can run it; index.ts connects it to the database and Gmail.

import { escapeHtml, formatDate } from "./email.ts";

type RideEmailKind = "booked" | "cancelled" | "passenger_cancelled" | "ride_cancelled";

// The database leaves out what this kind of email doesn't carry.
type EmailRide = {
  ride_date: string; // "YYYY-MM-DD"
  out_time: string;
  origin: string;
  destination: string;
  pickup: string;
  dropoff: string;
  price?: number;
  driver_name?: string;
  driver_phone?: string;
  passenger_name?: string; // Only to the driver, when a passenger cancels.
  // A leg of a return trip (0055): its pair and which leg it is.
  pair_id?: string;
  leg?: "out" | "return";
};

export type RideEmail = {
  ids: number[];
  kind: RideEmailKind;
  to_name: string;
  to_email: string;
  rides: EmailRide[];
};

type Copy = {
  subject: (rides: EmailRide[]) => string;
  intro: (rides: EmailRide[]) => string;
  page: "my-rides" | "dashboard";
};

const firstRide = (rides: EmailRide[]) => `${formatDate(rides[0].ride_date)}, ${rides[0].out_time}`;

const COPY: Record<RideEmailKind, Copy> = {
  booked: {
    subject: (r) => (r.length === 1 ? `נרשמת לנסיעה: ${firstRide(r)}` : `נרשמת ל־${r.length} נסיעות`),
    intro: (r) => (r.length === 1 ? "ההרשמה שלך לנסיעה נקלטה:" : `ההרשמה שלך ל־${r.length} נסיעות נקלטה:`),
    page: "my-rides",
  },
  cancelled: {
    subject: (r) => (r.length === 1 ? `ההרשמה בוטלה: ${firstRide(r)}` : `ההרשמה ל־${r.length} נסיעות בוטלה`),
    intro: (r) =>
      r.length === 1 ? "ביטלת את ההרשמה לנסיעה, והמקום התפנה:" : "ביטלת את ההרשמה לנסיעות האלה, והמקומות התפנו:",
    page: "my-rides",
  },
  ride_cancelled: {
    subject: (r) =>
      r.length === 1 ? `הנהגת ביטלה את הנסיעה: ${firstRide(r)}` : `הנהגת ביטלה ${r.length} נסיעות שנרשמת אליהן`,
    intro: (r) =>
      r.length === 1
        ? "הנהגת ביטלה את הנסיעה שנרשמת אליה, ולא תחויבי עליה:"
        : "הנהגת ביטלה את הנסיעות האלה שנרשמת אליהן, ולא תחויבי עליהן:",
    page: "my-rides",
  },
  passenger_cancelled: {
    subject: (r) => (r.length === 1 ? `נוסעת ביטלה הרשמה: ${firstRide(r)}` : `${r.length} ביטולי הרשמה לנסיעות שלך`),
    intro: (r) =>
      r.length === 1
        ? "נוסעת ביטלה את ההרשמה לנסיעה שלך, והמקום התפנה:"
        : "נוסעות ביטלו את ההרשמה לנסיעות שלך, והמקומות התפנו:",
    page: "dashboard",
  },
};

// The outbounds of an email whose rides all come in outbound-and-return pairs
// of the same date — both legs of one pair, on one date — one per date, in
// date order; null otherwise (docs/RETURN-TRIP-SPEC.md §6.4). Two pairs on the
// same date don't count: "ל־N ימים" would then miscount.
export function roundTrips(rides: EmailRide[]) {
  const legs = new Map<string, EmailRide[]>();
  for (const ride of rides) {
    if (!ride.pair_id || !ride.leg) return null;
    const key = `${ride.pair_id} ${ride.ride_date}`;
    legs.set(key, [...(legs.get(key) ?? []), ride]);
  }
  const outbounds: EmailRide[] = [];
  for (const pair of legs.values()) {
    const out = pair.find((r) => r.leg === "out");
    if (pair.length !== 2 || !out || !pair.some((r) => r.leg === "return")) return null;
    outbounds.push(out);
  }
  if (new Set(outbounds.map((r) => r.ride_date)).size !== outbounds.length) return null;
  return outbounds.sort((a, b) => a.ride_date.localeCompare(b.ride_date));
}

// Subjects and intros for an email of round trips; the passenger_cancelled
// email keeps its own, since it can mix several passengers.
const ROUND_TRIP: Partial<Record<RideEmailKind, { one: (when: string) => string; many: (days: number) => string; intro: string }>> = {
  booked: {
    one: (when) => `נרשמת להלוך וחזור: ${when}`,
    many: (days) => `נרשמת להלוך וחזור ל־${days} ימים`,
    intro: "ההרשמה שלך להלוך וחזור נקלטה:",
  },
  cancelled: {
    one: (when) => `ההרשמה להלוך וחזור בוטלה: ${when}`,
    many: (days) => `ההרשמה להלוך וחזור ל־${days} ימים בוטלה`,
    intro: "ביטלת את ההרשמה להלוך וחזור, והמקומות התפנו:",
  },
  ride_cancelled: {
    one: (when) => `הנהגת ביטלה את ההלוך והחזור: ${when}`,
    many: (days) => `הנהגת ביטלה את ההלוך והחזור ל־${days} ימים`,
    intro: "הנהגת ביטלה את ההלוך והחזור שנרשמת אליהם, ולא תחויבי עליהם:",
  },
};

// The email's subject and intro: today's, or the round trip's when every ride is one.
function headline(email: RideEmail) {
  const copy = COPY[email.kind];
  const roundTrip = ROUND_TRIP[email.kind];
  const outbounds = roundTrip && roundTrips(email.rides);
  if (!roundTrip || !outbounds) return { subject: copy.subject(email.rides), intro: copy.intro(email.rides) };
  return {
    subject: outbounds.length === 1 ? roundTrip.one(firstRide(outbounds)) : roundTrip.many(outbounds.length),
    intro: roundTrip.intro,
  };
}

const PAGE_LABEL = { "my-rides": "הנסיעות שלי", dashboard: "לוח נהגת שבועי" };

const rideTitle = (ride: EmailRide) =>
  `${formatDate(ride.ride_date)}, ${ride.out_time} · ${ride.origin} ← ${ride.destination}`;

// As formatPrice in lib/utils/format.ts, which the function can't import.
export const price =(value: number) => `₪${Number(value).toLocaleString("he-IL", { maximumFractionDigits: 2 })}`;

// The lines under a ride's title.
function rideLines(ride: EmailRide) {
  if (ride.passenger_name !== undefined) return [`הנוסעת: ${ride.passenger_name} · תחנת איסוף: ${ride.pickup}`];
  const lines = [`איסוף: ${ride.pickup} · הורדה: ${ride.dropoff}`];
  if (ride.price !== undefined) lines.push(`מחיר: ${price(ride.price)}`);
  if (ride.driver_name !== undefined) {
    lines.push(`הנהגת: ${ride.driver_name}${ride.driver_phone ? ` · טלפון: ${ride.driver_phone}` : ""}`);
  }
  return lines;
}

// siteUrl is the site's public address, for the links; optional.
export function buildRideEmail(email: RideEmail, siteUrl = "") {
  const copy = COPY[email.kind];
  const hello = `שלום${email.to_name ? ` ${email.to_name}` : ""},`;
  const { subject, intro } = headline(email);
  const base = siteUrl.replace(/\/$/, "");
  const pagePath = copy.page === "dashboard" ? `/dashboard?date=${email.rides[0].ride_date}` : "/my-rides";
  const pageUrl = base ? `${base}${pagePath}` : "";
  const settingsUrl = base ? `${base}/alerts` : "";
  const settings = "אפשר להפסיק את המיילים האלה בעמוד ההתראות";
  const link = (url: string, label: string) => (url ? `<a href="${escapeHtml(url)}">${label}</a>` : label);

  return {
    subject,
    text: [
      hello,
      intro,
      ...email.rides.map((ride) => [rideTitle(ride), ...rideLines(ride)].join("\n")),
      ...(pageUrl ? [`${PAGE_LABEL[copy.page]}: ${pageUrl}`] : []),
      settingsUrl ? `${settings}: ${settingsUrl}` : `${settings}.`,
    ].join("\n\n"),
    html: `<div dir="rtl" style="font-family:Arial,sans-serif;color:#22302a;text-align:right;">
<p>${escapeHtml(hello)}</p>
<p>${intro}</p>
${email.rides
  .map(
    (ride) => `<h3 style="margin:20px 0 6px;">${escapeHtml(rideTitle(ride))}</h3>
${rideLines(ride).map((line) => `<p style="margin:2px 0;">${escapeHtml(line)}</p>`).join("\n")}`,
  )
  .join("\n")}
${pageUrl ? `<p style="margin-top:24px;">${link(pageUrl, PAGE_LABEL[copy.page])}</p>` : ""}
<p style="color:#59665f;font-size:13px;">${link(settingsUrl, settings)}.</p>
</div>`,
  };
}
