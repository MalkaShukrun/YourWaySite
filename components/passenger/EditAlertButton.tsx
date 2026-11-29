"use client";

import { useState } from "react";
import { updateRideAlert } from "@/app/(app)/(passenger)/actions";
import { alertInput, RideAlertForm } from "@/components/passenger/RideAlertForm";
import { Toast } from "@/components/ui/Toast";
import type { RideAlert, RideGroup } from "@/lib/rides/types";

// "עריכה" on one of her alerts (spec C11): the alert form, filled from the
// alert. A start date already past opens as today, since the form can't keep
// a past date; matching starts today either way. Saved, the list reloads with
// "ההתראה עודכנה".
export function EditAlertButton({ alert, groups, today }: { alert: RideAlert; groups: RideGroup[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [saves, setSaves] = useState(0);
  const startDate = alert.start_date && alert.start_date < today ? today : (alert.start_date ?? "");

  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
        עריכה
      </button>
      {open && (
        <RideAlertForm
          title="עריכת התראה"
          description="מייל כשתפורסם נסיעה מתאימה או יתפנה בה מקום. תוקף: עד תאריך הסיום, או 7 ימים."
          groups={groups}
          today={today}
          initial={{
            origins: alert.origins,
            destinations: alert.destinations,
            startDate,
            endDate: alert.end_date ?? "",
            fromTime: alert.from_time?.slice(0, 5) ?? "",
            untilTime: alert.until_time?.slice(0, 5) ?? "",
          }}
          onSave={(fields) => updateRideAlert(alert.id, alertInput(fields))}
          onSaved={() => {
            setOpen(false);
            setSaves((n) => n + 1);
          }}
          onClose={() => setOpen(false)}
        />
      )}
      <Toast message={saves ? "ההתראה עודכנה" : ""} id={saves} />
    </>
  );
}
