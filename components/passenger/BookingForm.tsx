"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Check, Repeat } from "lucide-react";
import { bookRide } from "@/app/(app)/(passenger)/actions";
import { isPlaced, type Leg, type RideSummary, type Stop } from "@/lib/rides/types";
import { matchingStopId } from "@/lib/rides/pairs";
import { legLabel } from "@/lib/driver/pairs";
import { formatRideDate, formatShortRideDate, formatTime } from "@/lib/utils/dates";
import { formatPrice } from "@/lib/utils/format";
import { LazyRouteMap } from "@/components/map/LazyMaps";
import { iconProps } from "@/components/ui/icon";
import { radioGroupKeyDown, radioTabIndex } from "@/components/ui/radioGroup";
import { enterToggles } from "@/components/ui/checkbox";

// The other leg of a return trip on a date: it can be booked, it doesn't run
// (or was cancelled, or left), it's full, or she's already booked on it.
export type PartnerStatus = "open" | "none" | "full" | "booked";

type Partner = {
  routeId: string;
  leg: Leg;
  price: number;
  stops: Stop[];
  status: Record<string, PartnerStatus>; // by date, for each date shown
  times: Record<string, string>; // its departure by date, where it runs
};

type Props = {
  routeId: string;
  date: string; // the date being viewed
  price: number;
  stops: Stop[];
  canBook: boolean;
  blockedReason: string | null;
  alreadyBooked: boolean;
  ownRide?: boolean; // the driver viewing her own ride: shown, but nothing can be booked
  days: RideSummary[]; // the route's upcoming dates; several for a recurring ride
  bookedDates: string[]; // dates of this route the user is already booked on
  partner?: Partner | null; // the other leg of its return trip, when the ride has one
};

// "ביום אחד" / "ב־3 ימים".
const onDays = (n: number) => (n === 1 ? "ביום אחד" : `ב־${n} ימים`);

// Day selection (several days of a recurring ride at once), stop selection and
// one-click booking (SRS §4.2), with the route map below. A leg of a return
// trip says on every date tile how its partner stands that day ("עם חזור",
// "החזור מלא"…), and while a chosen date has room on the partner, offers it
// too: its own stops, and on each chosen date where it can be booked, a second
// booking (docs/RETURN-TRIP-SPEC.md §6.2).
export function BookingForm({ routeId, date, price, stops, canBook, blockedReason, alreadyBooked, ownRide = false, days, bookedDates, partner }: Props) {
  const pickups = stops.filter((s) => s.kind === "pickup");
  const dropoffs = stops.filter((s) => s.kind === "dropoff");
  const pickDays = days.length > 1;
  const [pickupId, setPickupId] = useState(pickups[0]?.id ?? "");
  const [dropoffId, setDropoffId] = useState(dropoffs[0]?.id ?? "");
  const [dates, setDates] = useState(canBook && !alreadyBooked ? [date] : []);
  const [withPartner, setWithPartner] = useState(false);
  const [partnerPickupId, setPartnerPickupId] = useState("");
  const [partnerDropoffId, setPartnerDropoffId] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const statusOf = (day: string): PartnerStatus => partner?.status[day] ?? "none";
  // The partner can be booked that day: it runs, and has room.
  const hasRoom = (day: string) => statusOf(day) === "open";
  const opensPartner = (chosen: string[]) => chosen.some(hasRoom);

  // Choosing dates where the partner can't be booked takes its switch away, and
  // its choice with it: it starts off again when it comes back.
  const toggleDate = (day: string) => {
    const next = dates.includes(day) ? dates.filter((d) => d !== day) : [...dates, day].sort();
    setDates(next);
    if (!opensPartner(next)) setWithPartner(false);
  };

  // Names from the page's own leg: on the outbound page the partner is "חזור".
  const partnerName = partner ? legLabel(partner.leg) : "";
  const thisName = partner ? legLabel(partner.leg === "out" ? "return" : "out") : "";
  // How the partner stands on a date, as every date tile says it, chosen or not.
  const partnerNote = (status: PartnerStatus) =>
    status === "none" ? `בלי ${partnerName}` : status === "full" ? `ה${partnerName} מלא` : status === "booked" ? `רשומה ל${partnerName}` : `עם ${partnerName}`;
  // The switch shows only while a chosen date has room on the partner — not
  // where it's full or doesn't run. The driver previewing her own ride sees
  // it, disabled, for the date she's viewing.
  const showPartner = Boolean(partner) && (ownRide ? hasRoom(date) : opensPartner(dates));
  const offerPartner = !ownRide && showPartner;
  const partnerOn = offerPartner && withPartner;
  const partnerDates = partnerOn ? dates.filter(hasRoom) : [];
  // The partner's time on the switch: that of the first chosen date it can be booked on.
  const switchDay = ownRide ? date : dates.find(hasRoom) ?? date;
  // Booked on this leg, with the partner still open that day: a link to book it alone.
  const partnerOnly = partner && bookedDates.find(hasRoom);

  const turnPartner = (on: boolean) => {
    setWithPartner(on);
    if (!on || !partner) return;
    // Her drop-off here is her pickup there, and the other way round.
    setPartnerPickupId(matchingStopId(partner.stops, "pickup", dropoffs.find((s) => s.id === dropoffId)?.label));
    setPartnerDropoffId(matchingStopId(partner.stops, "dropoff", pickups.find((s) => s.id === pickupId)?.label));
  };

  const submit = () =>
    startTransition(async () => {
      setError("");
      const result = await bookRide({
        routeId,
        dates,
        pickupStopId: pickupId,
        dropoffStopId: dropoffId,
        partner:
          partner && partnerDates.length > 0
            ? { routeId: partner.routeId, leg: partner.leg, dates: partnerDates, pickupStopId: partnerPickupId, dropoffStopId: partnerDropoffId }
            : undefined,
      });
      if (result?.error) setError(result.error);
    });

  // What will be booked, before she submits: both legs on some dates, this leg only on others.
  const onlyThis = dates.filter((d) => !partnerDates.includes(d));
  const summary = partnerOn && dates.length > 0
    ? [
        partnerDates.length > 0 && `הלוך וחזור ${onDays(partnerDates.length)}`,
        onlyThis.length > 0 &&
          `רק ${thisName} ${onDays(onlyThis.length)} (${onlyThis.map((d) => `${formatShortRideDate(d)} — ${partnerNote(statusOf(d))}`).join(", ")})`,
      ].filter(Boolean).join(" · ")
    : "";
  const rides = Math.max(dates.length, 1) + partnerDates.length;
  const total = price * Math.max(dates.length, 1) + (partner?.price ?? 0) * partnerDates.length;

  // With a day picker, booked days are shown there and the others stay open.
  const showBookedLink = pickDays ? days.every((d) => bookedDates.includes(d.ride_date) || d.seats_left <= 0) && bookedDates.length > 0 : alreadyBooked;
  const buttonLabel = pending
    ? "רושם…"
    : pickDays
      ? dates.length === 0 ? "בחרי לפחות יום אחד" : dates.length > 1 ? `הרשמה ל־${dates.length} ימים` : partnerDates.length ? "הרשמה להלוך וחזור" : "הרשמה לנסיעה"
      : canBook ? (partnerDates.length ? "הרשמה להלוך וחזור" : "הרשמה לנסיעה") : blockedReason;

  return (
    <>
      {pickDays && (
        <section className="booking-card ride-days">
          <div className="booking-step">
            <span className="step-number"><CalendarDays {...iconProps} size={16} /></span>
            <div><h2>בחרי ימים</h2><p>אפשר לסמן כמה ימים</p></div>
          </div>
          <DayOptions
            days={days}
            selected={dates}
            booked={bookedDates}
            onToggle={toggleDate}
            disabled={ownRide}
            partnerNote={partner ? (day) => partnerNote(statusOf(day)) : undefined}
          />
        </section>
      )}
      <section className="booking-card station-booking-card">
        <div className="booking-step">
          <span className="step-number">1</span>
          <div><h2>בחרי תחנת איסוף</h2><p>התחנה שבה תעלי לנסיעה</p></div>
        </div>
        <StopOptions className="pickup-options" stops={pickups} selected={pickupId} onSelect={setPickupId} hint="תחנת איסוף" />

        <div className="booking-step">
          <span className="step-number dropoff-step">2</span>
          <div><h2>בחרי תחנת הורדה</h2><p>התחנה שבה תרדי מהנסיעה</p></div>
        </div>
        <StopOptions className="dropoff-options" stops={dropoffs} selected={dropoffId} onSelect={setDropoffId} hint="תחנת הורדה" />

        {partner && showPartner && (
          <div className="partner-booking">
            <label className="return-switch">
              <input
                type="checkbox"
                role="switch"
                checked={partnerOn}
                disabled={!offerPartner}
                onChange={(event) => turnPartner(event.target.checked)}
                onKeyDown={enterToggles}
              />
              <span>
                להירשם גם לנסיעת ה{partnerName}
                <small><Repeat {...iconProps} size={15} /> {partnerName} ב־{formatTime(partner.times[switchDay] ?? "")} · {formatPrice(partner.price)}</small>
              </span>
            </label>
            {partnerOn && (
              <>
                <div className="booking-step">
                  <span className="step-number">3</span>
                  <div><h2>בחרי תחנת איסוף בנסיעת ה{partnerName}</h2><p>התחנה שבה תעלי לנסיעת ה{partnerName}</p></div>
                </div>
                <StopOptions
                  className="pickup-options"
                  stops={partner.stops.filter((s) => s.kind === "pickup")}
                  selected={partnerPickupId}
                  onSelect={setPartnerPickupId}
                  hint="תחנת איסוף"
                />
                <div className="booking-step">
                  <span className="step-number dropoff-step">4</span>
                  <div><h2>בחרי תחנת הורדה בנסיעת ה{partnerName}</h2><p>התחנה שבה תרדי מנסיעת ה{partnerName}</p></div>
                </div>
                <StopOptions
                  className="dropoff-options"
                  stops={partner.stops.filter((s) => s.kind === "dropoff")}
                  selected={partnerDropoffId}
                  onSelect={setPartnerDropoffId}
                  hint="תחנת הורדה"
                />
                {summary && <p className="partner-summary" aria-live="polite">{summary}</p>}
              </>
            )}
          </div>
        )}
        {partner && partnerOnly && !ownRide && (
          <Link className="partner-link" href={`/ride/${partner.routeId}?date=${partnerOnly}`}>
            להרשמה גם לנסיעת ה{partnerName} <ArrowLeft {...iconProps} size={16} />
          </Link>
        )}

        <div className="booking-action-row">
          <div className="booking-info">
            <div className="booking-summary">
              <span>
                {partnerDates.length > 0
                  ? `סה״כ ל־${rides} נסיעות`
                  : dates.length > 1 ? `סה״כ ל־${dates.length} נסיעות (${formatPrice(price)} לנסיעה)` : "מחיר הנסיעה שקבעה הנהגת"}
              </span>
              <strong>{formatPrice(total)}</strong>
            </div>
            <p className="booking-note">הנסיעה תופיע במעקב התשלומים אחרי היציאה.</p>
          </div>
          {ownRide ? (
            <div className="booked-link">
              <span>זו הנסיעה שלך · כך רואות אותה הנוסעות</span>
              <Link className="btn btn-secondary" href="/routes">למסלולים שלי</Link>
            </div>
          ) : showBookedLink ? (
            <div className="booked-link">
              <span>את רשומה לנסיעה</span>
              <Link className="btn btn-secondary" href="/my-rides">לנסיעות שלי</Link>
            </div>
          ) : (
            <button
              className="btn btn-primary"
              onClick={submit}
              disabled={
                (!pickDays && !canBook) || dates.length === 0 || pending || !pickupId || !dropoffId ||
                (partnerDates.length > 0 && (!partnerPickupId || !partnerDropoffId))
              }
            >
              {buttonLabel}
            </button>
          )}
        </div>
        {error && <p className="auth-error" role="alert">{error}</p>}
      </section>

      {stops.some(isPlaced) && (
        <section className="panel map-panel">
          <div className="panel-title">
            <div><h2>המסלול והתחנות</h2><span>תחנות שהגדירה הנהגת</span></div>
          </div>
          <LazyRouteMap stops={stops} selectedIds={[pickupId, dropoffId]} />
        </section>
      )}
    </>
  );
}

// The route's dates as toggles. Full days and days already booked can't be picked.
// A leg of a return trip says on every tile how the other leg stands that day.
function DayOptions({
  days,
  selected,
  booked,
  onToggle,
  disabled = false,
  partnerNote,
}: {
  days: RideSummary[];
  selected: string[];
  booked: string[];
  onToggle: (date: string) => void;
  disabled?: boolean;
  partnerNote?: (date: string) => string;
}) {
  return (
    <div className="trip-dates" role="group" aria-label="ימי הנסיעה">
      {days.map((day) => {
        const label = formatShortRideDate(day.ride_date);
        const isBooked = booked.includes(day.ride_date);
        const full = day.seats_left <= 0;
        const note = partnerNote?.(day.ride_date);
        const noteText = note && <small className="partner-note">{note}</small>;
        // Screen readers also hear the full date. The visible text stays in the
        // name, so voice control finds the chip by what it shows.
        const fullDate = <span className="sr-only"> ({formatRideDate(day.ride_date)})</span>;
        if (isBooked || full) {
          const detail = isBooked ? "רשומה" : "מלאה";
          return (
            <span key={day.ride_date} className="is-full">
              {label}{fullDate}<small>{detail}</small>
              {noteText}
            </span>
          );
        }
        const isSelected = selected.includes(day.ride_date);
        return (
          <button
            key={day.ride_date}
            type="button"
            className={isSelected ? "selected" : undefined}
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onToggle(day.ride_date)}
          >
            {label}{fullDate}<small>{day.seats_left} פנויים</small>
            {noteText}
          </button>
        );
      })}
    </div>
  );
}

function StopOptions({
  stops,
  selected,
  onSelect,
  className,
  hint,
}: {
  stops: Stop[];
  selected: string;
  onSelect: (id: string) => void;
  className: string;
  hint: string;
}) {
  if (stops.length === 0) return <p className="stop-options-empty">אין תחנות מוגדרות.</p>;
  return (
    <div className={`stop-options ${className}`} role="radiogroup" onKeyDown={radioGroupKeyDown}>
      {stops.map((stop, index) => (
        <button
          key={stop.id}
          type="button"
          role="radio"
          tabIndex={radioTabIndex(selected === stop.id, index, stops.some((s) => s.id === selected))}
          aria-checked={selected === stop.id}
          className={selected === stop.id ? "selected" : ""}
          onClick={() => onSelect(stop.id)}
        >
          <span className="radio-dot"></span>
          <div><strong>{stop.label}</strong><small>{hint} {index + 1}</small></div>
          {selected === stop.id && <Check {...iconProps} size={17} />}
        </button>
      ))}
    </div>
  );
}
