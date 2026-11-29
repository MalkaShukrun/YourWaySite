"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, BellRing, Check } from "lucide-react";
import { createRideAlert } from "@/app/(app)/(passenger)/actions";
import { alertInput, RideAlertForm } from "@/components/passenger/RideAlertForm";
import { iconProps } from "@/components/ui/icon";
import type { RideGroup } from "@/lib/rides/types";

// `date` is both the start and the end date, unless `endDate` is given.
type Initial = { origins?: string[]; destinations?: string[]; date?: string; endDate?: string; from?: string; to?: string };

// "עדכנו אותי" (spec C10), in two places, for the same kind of alert:
// - a search with no results: inside the "no results" card, filled from the
//   search — the places, its date, its departure times;
// - a full ride's card (`onCard`): in its footer, filled from the card — its
//   places and dates.
// The button opens a form she can change before saving. Saved, it gives way
// to a note with a link to her alerts.
export function RideAlertButton({ onCard = false, groups, initial, today }: { onCard?: boolean; groups: RideGroup[]; initial: Initial; today: string }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  if (saved) {
    return (
      <div className={`ride-alert-saved ${onCard ? "on-card" : ""}`} role="status">
        <span className="ride-alert-saved-icon" aria-hidden="true"><Check {...iconProps} size={onCard ? 14 : 16} strokeWidth={3} /></span>
        <span className="ride-alert-saved-text">
          <span>
            {/* On a card, the check says it; screen readers still hear it. */}
            {onCard ? <span className="visually-hidden">ההתראה נשמרה, </span> : <>ההתראה נשמרה,{" "}</>}
            <Link href="/alerts" className="ride-alert-saved-link">
              להתראות שלי <ArrowLeft {...iconProps} size={onCard ? 14 : 16} />
            </Link>
          </span>
          {!onCard && <small>נשלח לך מייל כשתפורסם נסיעה מתאימה או יתפנה בה מקום.</small>}
        </span>
      </div>
    );
  }

  // On a card, short, to match the size of the other cards' "לפרטים והרשמה",
  // with the full ask in its name.
  const cardName = "עדכנו אותי כשיתפנה מקום";
  return (
    <>
      <button
        type="button"
        className="btn btn-primary"
        aria-label={onCard ? cardName : undefined}
        title={onCard ? cardName : undefined}
        onClick={() => setOpen(true)}
      >
        <BellRing {...iconProps} size={18} /> עדכנו אותי
      </button>
      {/* Filled afresh from the search or the card each time it opens. */}
      {open && (
        <RideAlertForm
          title="התראה על נסיעה"
          description="מייל כשתפורסם נסיעה מתאימה או יתפנה בה מקום. תוקף: עד תאריך הסיום, או 7 ימים."
          groups={groups}
          today={today}
          initial={{
            origins: initial.origins ?? [],
            destinations: initial.destinations ?? [],
            startDate: initial.date ?? "",
            endDate: initial.endDate ?? initial.date ?? "",
            fromTime: initial.from ?? "",
            untilTime: initial.to ?? "",
          }}
          onSave={(fields) => createRideAlert(alertInput(fields))}
          onSaved={() => {
            setOpen(false);
            setSaved(true);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
