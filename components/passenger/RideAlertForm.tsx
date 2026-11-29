"use client";

import { useState, useTransition, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowLeftRight, BellRing, MapPin } from "lucide-react";
import { ModalForm } from "@/components/ui/ModalForm";
import { DatePicker } from "@/components/ui/DatePicker";
import { TimePicker } from "@/components/ui/TimePicker";
import { MultiSelect } from "@/components/ui/Select";
import { iconProps } from "@/components/ui/icon";
import { placeOptions } from "@/lib/rides/search";
import type { RideGroup } from "@/lib/rides/types";

type AlertFields = {
  origins: string[];
  destinations: string[];
  startDate: string;
  endDate: string;
  fromTime: string;
  untilTime: string;
};

// What the server actions take: an empty field is left out.
export const alertInput = (f: AlertFields) => ({
  origins: f.origins,
  destinations: f.destinations,
  startDate: f.startDate || undefined,
  endDate: f.endDate || undefined,
  fromTime: f.fromTime || undefined,
  untilTime: f.untilTime || undefined,
});

// The alert form (spec C10, C11): places at each end, a date range and a
// departure-time range. Saving a new alert and editing one both open it,
// portaled to <body> like the other modal forms.
export function RideAlertForm({
  title,
  description,
  groups,
  today,
  initial,
  onSave,
  onSaved,
  onClose,
}: {
  title: string;
  description: string;
  groups: RideGroup[];
  today: string;
  initial: AlertFields;
  onSave: (fields: AlertFields) => Promise<{ error?: string }>;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [fields, setFields] = useState(initial);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const options = placeOptions(groups);
  const set = <K extends keyof AlertFields>(key: K) => (value: AlertFields[K]) => setFields((f) => ({ ...f, [key]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!fields.origins.length || !fields.destinations.length) return setError("יש לבחור מאיפה ולאן.");
    if (fields.startDate && fields.endDate && fields.startDate > fields.endDate) {
      return setError("תאריך ההתחלה לא יכול להיות אחרי תאריך הסיום.");
    }
    startTransition(async () => {
      setError("");
      const result = await onSave(fields);
      if (result.error) return setError(result.error);
      onSaved();
    });
  };

  return createPortal(
    <ModalForm
      icon={<BellRing {...iconProps} size={20} />}
      title={title}
      description={description}
      error={error}
      submitLabel={pending ? "שומר…" : "שמירה"}
      submitDisabled={pending}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="form-grid compact ride-alert-fields">
        <div className="ride-alert-places">
          <div className="field">
            <span>מאיפה</span>
            <MultiSelect label="מאיפה" values={fields.origins} onChange={set("origins")} options={options} allLabel="בחרי מקום" icon={<MapPin {...iconProps} size={20} />} />
          </div>
          {/* For the ride back: origin and destination trade places, as in the search. */}
          <button
            type="button"
            className="btn btn-secondary swap-places"
            aria-label="החלפת כיוון"
            title="החלפת כיוון"
            onClick={() => setFields((f) => ({ ...f, origins: f.destinations, destinations: f.origins }))}
          >
            <ArrowLeftRight {...iconProps} size={18} />
          </button>
          <div className="field">
            <span>לאן</span>
            <MultiSelect label="לאן" values={fields.destinations} onChange={set("destinations")} options={options} allLabel="בחרי מקום" icon={<MapPin {...iconProps} size={20} />} />
          </div>
        </div>
        <div className="field">
          <span>מתאריך</span>
          <DatePicker label="מתאריך" value={fields.startDate} onChange={set("startDate")} today={today} min={today} placeholder="מהיום" clearable />
        </div>
        <div className="field">
          <span>עד תאריך</span>
          <DatePicker label="עד תאריך" value={fields.endDate} onChange={set("endDate")} today={today} min={fields.startDate || today} placeholder="7 ימים" clearable />
        </div>
        <div className="field">
          <span>יציאה משעה</span>
          <TimePicker label="יציאה משעה" value={fields.fromTime} onChange={set("fromTime")} placeholder="כל שעה" />
        </div>
        <div className="field">
          <span>עד שעה</span>
          <TimePicker label="עד שעה" value={fields.untilTime} onChange={set("untilTime")} placeholder="כל שעה" />
        </div>
      </div>
      {/* The time picker has no "ניקוי" of its own. */}
      {(fields.fromTime || fields.untilTime) && (
        <button type="button" className="btn btn-secondary ride-alert-clear-times" onClick={() => setFields((f) => ({ ...f, fromTime: "", untilTime: "" }))}>
          כל שעה
        </button>
      )}
    </ModalForm>,
    document.body,
  );
}
