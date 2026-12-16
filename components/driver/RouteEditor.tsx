"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Controller, useFieldArray, useForm, useWatch, type FieldErrors, type Path } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarDays, Check, Clock, Info, Lock, MapPin, Plus, Repeat, Route, Users } from "lucide-react";
import { addOppositeRoute, saveRoute, saveRoutePair, updateRoute } from "@/app/(app)/(driver)/actions";
import { LazyRouteEditorMap } from "@/components/map/LazyMaps";
import { ConfirmInline } from "@/components/ui/ConfirmInline";
import { DatePicker } from "@/components/ui/DatePicker";
import { Select } from "@/components/ui/Select";
import { TimePicker } from "@/components/ui/TimePicker";
import { iconProps } from "@/components/ui/icon";
import { enterToggles } from "@/components/ui/checkbox";
import type { Leg as PairLeg, RideGroup } from "@/lib/rides/types";
import type { EditableRoute } from "@/lib/driver/types";
import { legLabel, reverseGroupOf, reversedStops } from "@/lib/driver/pairs";
import { formatRideDate } from "@/lib/utils/dates";
import { groupLabel, RIDE_WEEKDAYS, WEEKDAY_LETTERS } from "@/lib/utils/format";
import { groupArea } from "@/lib/utils/places";
import {
  NOTES_MAX,
  routeFormSchema,
  STOP_LABEL_EMPTY,
  STOP_LABEL_MAX,
  type ReturnValues,
  type RouteFormValues,
} from "@/lib/validation/route";
import { useHydrated } from "@/components/ui/useHydrated";

const ROUTE_HINT = "לא מצאת את המסלול? צרי קשר להוספתו.";
const NO_REVERSE_GROUP = "אין מסלול בכיוון ההפוך. יש לפנות למנהלת המערכת.";

type Props = {
  groups: RideGroup[];
  route: EditableRoute | null;
  // A new route copied from another of hers; with `copyReturn`, a pair copied
  // from both its legs (copyFrom is the outbound).
  copyFrom?: EditableRoute | null;
  copyReturn?: EditableRoute | null;
  // A new route in the other direction of this one, linked to it (spec §5.5).
  opposite?: EditableRoute | null;
  today: string;
};

type Leg = "out" | "ret";
type EditorStop = RouteFormValues["stops"][number];

// One message for the stop list: missing names together, otherwise the first
// stop's own problem (e.g. a one-letter name).
function stopLabelError(stops: unknown) {
  if (!Array.isArray(stops)) return undefined;
  const messages = stops.map((s: { label?: { message?: string } } | undefined) => s?.label?.message).filter(Boolean);
  if (messages.length === 0) return undefined;
  return messages.includes(STOP_LABEL_EMPTY) ? "יש לתת שם לכל תחנה" : messages[0];
}

// Section 4's first error. A return's is named as the return's unless it
// already says so; the other direction of an existing route is all she edits
// there, so its errors need no name.
function returnError(errors: FieldErrors<RouteFormValues>["ret"], named: boolean) {
  const message =
    errors?.groupId?.message ??
    errors?.outTime?.message ??
    errors?.seats?.message ??
    errors?.price?.message ??
    errors?.notes?.message ??
    errors?.stops?.message ??
    errors?.stops?.root?.message ??
    stopLabelError(errors?.stops);
  return message && named && !message.includes("חזור") ? `בנסיעת החזור: ${message}` : message;
}

const copiedStops = (stops: EditableRoute["stops"]): EditorStop[] =>
  stops.map((s) => ({ id: "", kind: s.kind, label: s.label, lat: s.lat, lng: s.lng }));

const sameStops = (a: EditorStop[], b: EditorStop[]) =>
  JSON.stringify(a.map(({ kind, label, lat, lng }) => [kind, label, lat, lng])) ===
  JSON.stringify(b.map(({ kind, label, lat, lng }) => [kind, label, lat, lng]));

// Add a route: details, days & times, and stops — marking them on the map is
// optional (SRS §5.1). A new route can have its return in section 5: a second
// route, published with it and linked to it (docs/RETURN-TRIP-SPEC.md §5.1).
// A route a passenger has booked (`route.has_bookings`) is shown read-only; the
// only changes it takes are its note and its stops — except the stops a
// booking uses (`route.stops_in_use`), which stay as they are. A route nobody
// has booked stays editable in full. `copyFrom` fills a new route from another
// of her rides: everything stays editable and the date is left to choose — the
// copy is a new ride, not the old one moved. `opposite` shows an existing route
// read-only and adds the other direction to it in section 5 (§5.5).
export function RouteEditor({ groups, route, copyFrom, copyReturn, opposite, today }: Props) {
  const locked = route !== null && route.has_bookings;
  // The outbound part only shows the existing route when adding its other direction.
  const readOnly = locked || !!opposite;
  // The saved stops a booking uses: they can't be renamed, moved or removed.
  const fixedIds: ReadonlySet<string> = new Set(
    locked ? route.stops_in_use : opposite ? opposite.stops.map((s) => s.id) : [],
  );
  const source = route ?? copyFrom ?? opposite;
  const mode = opposite ? "opposite" : "pair";
  // Section 4: a new ride's return, or the other direction of `opposite`.
  const withReturn = !route;
  const visible = (groupId: string | undefined) => groups.find((g) => g.id === groupId)?.id;
  // The return's group from the outbound's places: from a route's own, since
  // its group may be hidden now, or from the group picked in the editor.
  const reverseOf = (from: string | { origin: string; destination: string }) =>
    reverseGroupOf(groups, typeof from === "string" ? groups.find((g) => g.id === from) : from)?.id ?? "";

  // The stop (by leg and index) waiting for a click on the map.
  const [placing, setPlacing] = useState<{ leg: Leg; index: number } | null>(null);
  // Which leg's stops the map shows and places.
  const [mapLeg, setMapLeg] = useState<Leg>(opposite ? "ret" : "out");
  const [serverError, setServerError] = useState("");
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated();
  // The return is filled once, when it's first turned on; then it's hers.
  const [returnFilled, setReturnFilled] = useState(Boolean(copyReturn || opposite));
  // Once she picks the return's group herself, the outbound's group no longer moves it.
  const returnGroupTouched = useRef(Boolean(copyReturn));
  // The return's stops as last filled from the outbound, to ask before replacing her own.
  const lastFill = useRef<EditorStop[]>(opposite ? reversedStops(opposite.stops) : []);
  const [confirmRefill, setConfirmRefill] = useState(false);

  const initialGroup = locked || opposite ? source!.group_id : visible(source?.group_id) ?? groups[0]?.id ?? "";
  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<RouteFormValues>({
    resolver: zodResolver(routeFormSchema(mode)),
    defaultValues: {
      // An editable ride's group may have been hidden since: fall back to the
      // first visible group, which is what the select shows.
      groupId: initialGroup,
      kind: source?.kind ?? "recurring",
      // One-time rides have no weekdays.
      weekdays: source?.weekdays.length ? source.weekdays : [0, 2, 4],
      rideDate: copyFrom ? "" : (route ?? opposite)?.ride_date ?? today,
      outTime: source ? source.out_time.slice(0, 5) : "07:15",
      seats: String(source?.seats ?? 4),
      price: String(source?.price ?? ""),
      notes: source?.notes ?? "",
      // Copied stops have no id: they are new stops of the new route.
      stops: source?.stops.map((s) => ({ id: copyFrom ? "" : s.id, kind: s.kind, label: s.label, lat: s.lat, lng: s.lng })) ?? [],
      hasReturn: Boolean(copyReturn || opposite),
      ret: copyReturn
        ? {
            groupId: visible(copyReturn.group_id) ?? reverseOf(copyFrom ?? { origin: copyReturn.destination, destination: copyReturn.origin }),
            outTime: copyReturn.out_time.slice(0, 5),
            seats: String(copyReturn.seats),
            price: String(copyReturn.price),
            notes: copyReturn.notes ?? "",
            stops: copiedStops(copyReturn.stops),
          }
        : opposite
          ? {
              groupId: reverseOf(opposite),
              outTime: "",
              seats: String(opposite.seats),
              price: String(opposite.price),
              notes: opposite.notes ?? "",
              stops: reversedStops(opposite.stops),
            }
          : { groupId: "", outTime: "", seats: "", price: "", notes: "", stops: [] },
    },
  });
  const outStops = useFieldArray({ control, name: "stops", keyName: "key" });
  const retStops = useFieldArray({ control, name: "ret.stops", keyName: "key" });
  const kind = useWatch({ control, name: "kind" });
  const groupId = useWatch({ control, name: "groupId" });
  const weekdays = useWatch({ control, name: "weekdays" });
  const rideDate = useWatch({ control, name: "rideDate" });
  const stops = useWatch({ control, name: "stops" });
  const notes = useWatch({ control, name: "notes" });
  const hasReturn = useWatch({ control, name: "hasReturn" });
  const retGroupId = useWatch({ control, name: "ret.groupId" });
  const retStopValues = useWatch({ control, name: "ret.stops" });
  const retNotes = useWatch({ control, name: "ret.notes" });
  const areaOf = (id: string) => {
    const group = groups.find((g) => g.id === id);
    return group ? groupArea(group.origin, group.destination) : null;
  };
  const dateLabel = kind === "recurring" ? "תאריך התחלה" : "תאריך הנסיעה";
  const legName = (leg: Leg) => (opposite ? (leg === "out" ? "הנסיעה הקיימת" : "הנסיעה החדשה") : leg === "out" ? "הלוך" : "חזור");

  const isFixed = (leg: Leg, stop: { id: string }) => leg === "out" && fixedIds.has(stop.id);

  const toggleDay = (day: number) =>
    setValue(
      "weekdays",
      weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day].sort(),
      { shouldValidate: true },
    );

  // Fills the return from the outbound (§5.1): the reverse group, its seats,
  // price and note, and its stops reversed.
  const fillReturn = () => {
    const out = getValues();
    setValue("ret.groupId", reverseOf(out.groupId));
    setValue("ret.seats", out.seats);
    setValue("ret.price", out.price);
    setValue("ret.notes", out.notes);
    refillStops();
    setReturnFilled(true);
  };
  const refillStops = () => {
    const filled = reversedStops(getValues("stops"));
    retStops.replace(filled);
    lastFill.current = filled;
    setConfirmRefill(false);
    setPlacing(null);
  };

  const onSubmit = (values: RouteFormValues) =>
    startTransition(async () => {
      setServerError("");
      const { hasReturn: withRet, ret, ...out } = values;
      const result = opposite
        ? await addOppositeRoute(opposite.id, ret as ReturnValues)
        : locked
          ? await updateRoute(route.id, { notes: values.notes, stops: values.stops })
          : !route && withRet
            ? await saveRoutePair(out, ret as ReturnValues)
            : await saveRoute(out, route?.id ?? null);
      if (result?.error) setServerError(result.error);
    });

  // Seats and price, and the note, of a leg. The return's are named for screen
  // readers ("מקומות פנויים — נסיעת חזור"), since the outbound's are on the page too.
  const renderSeatsAndPrice = (leg: Leg) => {
    const named = (label: string) => (leg === "ret" ? `${label} — ${returnTitle}` : undefined);
    return (
      <div className="form-grid compact side-by-side">
        <label className="field">
          <span>מקומות פנויים</span>
          <div className="input-shell"><Users {...iconProps} size={20} /><input inputMode="numeric" aria-label={named("מקומות פנויים")} {...register(leg === "out" ? "seats" : "ret.seats")} /></div>
        </label>
        <label className="field">
          <span>מחיר לכל נוסעת</span>
          <div className="input-shell price-input"><span>₪</span><input inputMode="decimal" aria-label={named("מחיר לכל נוסעת")} {...register(leg === "out" ? "price" : "ret.price")} placeholder="0" /></div>
        </label>
      </div>
    );
  };
  const renderNotes = (leg: Leg) => (
    <label className="field route-notes">
      <span>הערות לנוסעות <small className="optional-tag">לא חובה</small></span>
      <div className="input-shell textarea-shell">
        <textarea
          {...register(leg === "out" ? "notes" : "ret.notes")}
          rows={3}
          maxLength={NOTES_MAX}
          placeholder="לדוגמה: אפשר לעלות עם עגלה, אני מחכה עד 5 דקות"
          aria-label={leg === "ret" ? `הערות לנוסעות — ${returnTitle}` : undefined}
          aria-invalid={Boolean(leg === "out" ? errors.notes : errors.ret?.notes)}
        />
      </div>
      <small className="char-count" aria-live="polite">{(leg === "out" ? notes : retNotes).length}/{NOTES_MAX}</small>
    </label>
  );

  const renderStopList = (leg: Leg, stopKind: "pickup" | "dropoff") => {
    const array = leg === "out" ? outStops : retStops;
    const values = leg === "out" ? stops : retStopValues;
    const prefix = leg === "out" ? "stops" : "ret.stops";
    const legErrors = leg === "out" ? errors.stops : errors.ret?.stops;
    const editable = leg === "ret" || !opposite;
    return (
      <div className={`editor-stop-group ${stopKind === "dropoff" ? "dropoff-editor-group" : ""}`}>
        <div className={`stop-group-label ${stopKind}-label`}><i></i>{stopKind === "pickup" ? "תחנות איסוף" : "תחנות הורדה"}</div>
        <div className={`editor-stops ${stopKind === "dropoff" ? "dropoff-editor-stops" : ""}`}>
          {array.fields.map((field, index) => {
            if (field.kind !== stopKind) return null;
            const fixed = isFixed(leg, field) || !editable;
            const placed = values[index]?.lat != null;
            const armed = placing?.leg === leg && placing.index === index;
            const number = array.fields.slice(0, index + 1).filter((f) => f.kind === stopKind).length;
            return (
              <div
                key={field.key}
                className={fixed ? "is-fixed" : ""}
                title={isFixed(leg, field) && !opposite ? "כבר נרשמו נוסעות לתחנה הזו, ולכן אי אפשר לשנות או למחוק אותה" : undefined}
              >
                <span aria-hidden="true">{number}</span>
                {/* Read-only rather than disabled: a disabled input drops its value from the form. */}
                <input
                  {...register(`${prefix}.${index}.label` as Path<RouteFormValues>)}
                  aria-label={`${stopKind === "pickup" ? "תחנת איסוף" : "תחנת הורדה"} ${number}`}
                  placeholder="שם התחנה (לדוגמה: צומת ביג)"
                  maxLength={STOP_LABEL_MAX}
                  autoFocus={!field.label}
                  readOnly={fixed}
                  aria-disabled={fixed || undefined}
                  aria-invalid={Boolean(legErrors?.[index]?.label)}
                />
                {/* A stop a booking uses can't be placed or removed. */}
                {!fixed && (
                  <>
                    <button
                      type="button"
                      className={`stop-place ${placed ? "is-placed" : ""} ${armed ? "is-armed" : ""}`}
                      onClick={() => {
                        setMapLeg(leg);
                        setPlacing(armed ? null : { leg, index });
                      }}
                      aria-pressed={armed}
                      aria-label={placed ? "שינוי המיקום על המפה" : "סימון על המפה"}
                      title={placed ? "מסומנת על המפה — לחצי לשינוי" : "סימון על המפה (לא חובה)"}
                    >
                      <MapPin {...iconProps} size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPlacing(null);
                        array.remove(index);
                      }}
                      aria-label="מחיקת התחנה"
                    >
                      ×
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
        {editable && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setPlacing(null);
              array.append({ id: "", kind: stopKind, label: "", lat: null, lng: null });
            }}
          >
            <Plus {...iconProps} size={18} />
            {stopKind === "pickup" ? "הוספת תחנת איסוף" : "הוספת תחנת הורדה"}
          </button>
        )}
      </div>
    );
  };

  const firstError =
    errors.groupId?.message ??
    errors.weekdays?.message ??
    errors.rideDate?.message ??
    errors.outTime?.message ??
    errors.seats?.message ??
    errors.price?.message ??
    errors.notes?.message ??
    errors.stops?.message ??
    errors.stops?.root?.message ??
    stopLabelError(errors.stops) ??
    returnError(errors.ret, !opposite);

  // The days line in section 5: the return runs when the outbound does [Q1].
  const daysLine = opposite ? sameDaysLine(opposite.kind, opposite.weekdays, opposite.ride_date) : sameDaysLine(kind, weekdays, rideDate);
  const mapStops = mapLeg === "out" || !hasReturn ? stops : retStopValues;
  // The map's stops that stay put: the outbound's that a booking uses (or the existing route's).
  const mapFixedIds: ReadonlySet<string> = mapLeg === "out" || !hasReturn ? fixedIds : new Set();
  const mapArea = areaOf(mapLeg === "out" || !hasReturn ? groupId : retGroupId);
  const returnTitle = opposite ? "הנסיעה בכיוון ההפוך" : "נסיעת חזור";
  // A leg of a pair: the switch under the title leads to its other leg.
  const pair = route?.leg && route.partner_id ? { leg: route.leg, partnerId: route.partner_id } : null;
  // No group to fill the return with: none goes back the other way, or none can be told apart.
  const outbound = opposite ?? groupId;
  const noReverseGroup = hasReturn && !!outbound && !reverseOf(outbound);
  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate>
      <div className="welcome">
        <div>
          <p>הגדרת נסיעה</p>
          <h1>{route ? "עריכת מסלול" : opposite ? "נסיעה בכיוון ההפוך" : copyFrom ? "שכפול נסיעה" : "מסלול חדש"}</h1>
          {pair && <LegSwitch leg={pair.leg} partnerId={pair.partnerId} />}
          {pair && (
            <p className="editor-leg-note">
              שתי הנסיעות מקושרות, וכל אחת נשמרת בנפרד. שמרי את השינויים לפני המעבר לנסיעת ה{legLabel(otherLeg(pair.leg))}.
            </p>
          )}
        </div>
      </div>

      <div className="editor-layout">
        <section className="panel editor-form">
          {/* One note at most; its look says what kind it is. */}
          {locked && (
            <p className="editor-note is-warning">
              <Lock {...iconProps} size={18} />
              כבר נרשמו נוסעות — אפשר לערוך את ההערה, להוסיף תחנות ולשנות תחנות שאף אחת לא נרשמה אליהן. לשינוי פרטים אחרים: שכפלי את הנסיעה, שני את מה שצריך והסירי את המסלול הזה.
            </p>
          )}
          {route && !locked && <p className="editor-note is-quiet">עדיין לא נרשמו נוסעות — אפשר לשנות הכול.</p>}
          {copyFrom && (
            <p className="editor-note is-success">
              <Check {...iconProps} size={18} />
              {copyReturn ? "פרטי הנסיעה ונסיעת החזור הועתקו. בחרי תאריך ושמרי." : "פרטי הנסיעה הועתקו. בחרי תאריך ושמרי."}
            </p>
          )}
          {opposite && (
            <p className="editor-note">
              <Info {...iconProps} size={18} />
              הנסיעה הקיימת לא משתנה. הגדירי למטה את הנסיעה בכיוון ההפוך — היא תתפרסם ותקושר אליה.
            </p>
          )}
          <fieldset className="editor-section" disabled={readOnly}>
            <SectionHeading n={1} title="מסלול" />
            <div className="field">
              <span className="field-label-hint">
                מסלול נסיעה
                <span className="hint" tabIndex={0} role="img" aria-label={ROUTE_HINT}>
                  <Info {...iconProps} size={16} />
                  <span className="hint-bubble" role="tooltip">{ROUTE_HINT}</span>
                </span>
              </span>
              <Controller
                control={control}
                name="groupId"
                render={({ field }) => (
                  <Select
                    label="קבוצת נסיעה"
                    value={field.value}
                    onChange={(value) => {
                      field.onChange(value);
                      // The return follows to the reverse group until she picks one herself.
                      if (returnFilled && !returnGroupTouched.current) setValue("ret.groupId", reverseOf(value));
                    }}
                    options={groups.map((g) => ({ value: g.id, label: groupLabel(g.origin, g.destination) }))}
                    icon={<Route {...iconProps} size={20} />}
                    searchable
                  />
                )}
              />
            </div>
            <div className="kind-switch">
              <button type="button" className={kind === "recurring" ? "active" : ""} onClick={() => setValue("kind", "recurring", { shouldValidate: true })}>
                <Repeat {...iconProps} size={20} /> נסיעה קבועה
              </button>
              <button type="button" className={kind === "one_time" ? "active" : ""} onClick={() => setValue("kind", "one_time", { shouldValidate: true })}>
                <CalendarDays {...iconProps} size={20} /> נסיעה חד־פעמית
              </button>
            </div>
          </fieldset>

          <fieldset className="editor-section" disabled={readOnly}>
            <SectionHeading n={2} title="מתי" />
            {kind === "recurring" && (
              <div className="day-picker" role="group" aria-label="ימים בשבוע">
                {RIDE_WEEKDAYS.map((day, index) => (
                  <button type="button" key={day} className={weekdays.includes(index) ? "active" : ""} aria-pressed={weekdays.includes(index)} onClick={() => toggleDay(index)}>
                    {day}
                  </button>
                ))}
              </div>
            )}
            <div className="form-grid compact">
              {/* One-time: the ride's date. Recurring: the first date it runs. */}
              <div className="field">
                <span>{dateLabel}</span>
                <Controller
                  control={control}
                  name="rideDate"
                  render={({ field }) => (
                    <DatePicker label={dateLabel} value={field.value} onChange={field.onChange} today={today} min={today} />
                  )}
                />
              </div>
              <div className="field">
                <span>שעת יציאה</span>
                <Controller
                  control={control}
                  name="outTime"
                  render={({ field }) => <TimePicker label="שעת יציאה" value={field.value} onChange={field.onChange} />}
                />
              </div>
            </div>
          </fieldset>

          <div className="editor-section">
            {/* The note stays editable on a booked route; the rest is fixed. */}
            <fieldset className="editor-fields" disabled={readOnly}>
              <SectionHeading n={3} title="מקומות ומחיר" />
              {renderSeatsAndPrice("out")}
            </fieldset>
            <fieldset className="editor-fields" disabled={!!opposite}>
              {renderNotes("out")}
            </fieldset>
          </div>

          <div className={`editor-section ${opposite ? "is-readonly" : ""}`}>
            <SectionHeading n={4} title="תחנות איסוף והורדה" hint="הגדירי בנפרד תחנות איסוף ותחנות הורדה" />
            {renderStopList("out", "pickup")}
            {renderStopList("out", "dropoff")}
          </div>

          {/* The return in the outbound's look: its route (5), when (6), seats
              and price (7) and stops (8), each a section like 1–4. */}
          {withReturn && (
            <div className="return-section">
              <div className="editor-section">
                <SectionHeading
                  n={5}
                  title={returnTitle}
                  hint={
                    opposite
                      ? "נסיעה נפרדת, מוקדמת או מאוחרת מהנסיעה הקיימת — נוסעות יוכלו להירשם לשתיהן יחד"
                      : "נסיעה נפרדת בכיוון ההפוך — נוסעות יוכלו להירשם להלוך וחזור יחד"
                  }
                />
                {!opposite && (
                  <label className="return-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={hasReturn}
                      onChange={(event) => {
                        setValue("hasReturn", event.target.checked);
                        if (event.target.checked && !returnFilled) fillReturn();
                        if (!event.target.checked) {
                          setMapLeg("out");
                          if (placing?.leg === "ret") setPlacing(null);
                        }
                      }}
                      onKeyDown={enterToggles}
                    />
                    <span>יש גם נסיעת חזור</span>
                  </label>
                )}
                {hasReturn && (
                  <div className="field return-route">
                    <span className="field-label-hint">
                      מסלול נסיעה
                      <span className="hint" tabIndex={0} role="img" aria-label={ROUTE_HINT}>
                        <Info {...iconProps} size={16} />
                        <span className="hint-bubble" role="tooltip">{ROUTE_HINT}</span>
                      </span>
                    </span>
                    <Controller
                      control={control}
                      name="ret.groupId"
                      render={({ field }) => (
                        <Select
                          label={`קבוצת נסיעה — ${returnTitle}`}
                          value={field.value}
                          onChange={(value) => {
                            returnGroupTouched.current = true;
                            field.onChange(value);
                          }}
                          options={[
                            { value: "", label: "בחרי קבוצת נסיעה" },
                            ...groups.map((g) => ({ value: g.id, label: groupLabel(g.origin, g.destination) })),
                          ]}
                          icon={<Route {...iconProps} size={20} />}
                          searchable
                        />
                      )}
                    />
                    {/* No group goes back the other way: say so. She can still pick another above. */}
                    {!retGroupId && noReverseGroup && (
                      <p className="form-alert no-reverse-group" role="status">{NO_REVERSE_GROUP}</p>
                    )}
                  </div>
                )}
              </div>

              {hasReturn && (
                <>
                  <div className="editor-section">
                    <SectionHeading n={6} title={`מתי — ${returnTitle}`} />
                    {/* In the day picker's place: the return runs when the outbound does [Q1]. */}
                    <p className="return-days"><CalendarDays {...iconProps} size={18} /> {daysLine}</p>
                    <div className="form-grid compact">
                      <div className="field">
                        <span>{opposite ? "שעת יציאה" : "שעת חזור"}</span>
                        <Controller
                          control={control}
                          name="ret.outTime"
                          render={({ field }) => (
                            <TimePicker label={opposite ? `שעת יציאה — ${returnTitle}` : "שעת חזור"} value={field.value} onChange={field.onChange} placeholder="בחרי שעה" />
                          )}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="editor-section">
                    <SectionHeading n={7} title={`מקומות ומחיר — ${returnTitle}`} />
                    {renderSeatsAndPrice("ret")}
                    {renderNotes("ret")}
                  </div>

                  <div className="editor-section">
                    <SectionHeading n={8} title={`תחנות איסוף והורדה — ${returnTitle}`} hint="הגדירי בנפרד תחנות איסוף ותחנות הורדה" />
                    {/* Above the stops it fills. */}
                    <div className="return-refill">
                      {confirmRefill ? (
                        <ConfirmInline
                          question="להחליף את התחנות ששינית?"
                          confirmLabel="כן, להחליף"
                          pendingLabel="מחליף..."
                          pending={false}
                          onConfirm={refillStops}
                          onCancel={() => setConfirmRefill(false)}
                        />
                      ) : (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => (sameStops(getValues("ret.stops"), lastFill.current) ? refillStops() : setConfirmRefill(true))}
                        >
                          {opposite ? "העתקת התחנות מהנסיעה הקיימת בסדר הפוך" : "העתקת התחנות מההלוך בסדר הפוך"}
                        </button>
                      )}
                    </div>
                    {renderStopList("ret", "pickup")}
                    {renderStopList("ret", "dropoff")}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="editor-footer">
            {(firstError || serverError) && <p className="form-alert" role="alert">{serverError || firstError}</p>}
            <div className="editor-actions">
              {/* The main action first, as in the site's other forms. */}
              <button type="submit" className="btn btn-primary" disabled={!hydrated || pending}>
                {pending ? "שומר..." : "שמירה"}
              </button>
              <Link className="btn btn-secondary" href="/routes">חזרה</Link>
            </div>
          </div>
        </section>

        <section className="panel editor-map">
          <div className="panel-title">
            <div>
              <h2>סימון המסלול על המפה <small className="optional-tag">לא חובה</small></h2>
              {/* One hint: how to place a stop, and once one on the map can be dragged, how to move it. */}
              <p className="map-hint-line">
                {mapStops.some((s) => s.lat != null && !(s.id && mapFixedIds.has(s.id)))
                  ? "גררי תחנה לשינוי המיקום"
                  : <>לחצי על <MapPin {...iconProps} size={14} /> ליד תחנה ואז על המפה</>}
              </p>
            </div>
          </div>
          {hasReturn && (
            <div className="map-leg-switch" role="group" aria-label="התחנות שעל המפה">
              {(["out", "ret"] as const).map((leg) => (
                <button
                  key={leg}
                  type="button"
                  className={mapLeg === leg ? "active" : ""}
                  aria-pressed={mapLeg === leg}
                  onClick={() => {
                    setMapLeg(leg);
                    setPlacing(null);
                  }}
                >
                  <LegIcon leg={leg === "out" ? "out" : "return"} /> {legName(leg)}
                </button>
              ))}
            </div>
          )}
          {/* Only this leg is on the map; the switch to the other is under the title. */}
          {pair && (
            <p className="map-leg-caption"><LegIcon leg={pair.leg} /> התחנות של נסיעת ה{legLabel(pair.leg)}</p>
          )}
          <LazyRouteEditorMap
            stops={mapStops}
            area={mapArea}
            fixedIds={mapFixedIds}
            placing={placing && placing.leg === (hasReturn ? mapLeg : "out") ? mapStops[placing.index]?.kind ?? null : null}
            onPlace={(lat, lng) => {
              if (!placing) return;
              const array = placing.leg === "out" ? outStops : retStops;
              const values = placing.leg === "out" ? stops : retStopValues;
              array.update(placing.index, { ...values[placing.index], lat, lng });
              setPlacing(null);
            }}
            onMove={(index, lat, lng) => {
              const leg = hasReturn ? mapLeg : "out";
              if (leg === "out" && opposite) return;
              const array = leg === "out" ? outStops : retStops;
              const values = leg === "out" ? stops : retStopValues;
              array.update(index, { ...values[index], lat, lng });
            }}
          />
        </section>
      </div>
    </form>
  );
}

const otherLeg = (leg: PairLeg): PairLeg => (leg === "out" ? "return" : "out");

// A numbered section's heading; `hint` only where it says more than the title.
function SectionHeading({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="section-heading">
      <span>{n}</span>
      <div>
        <h2>{title}</h2>
        {hint && <p>{hint}</p>}
      </div>
    </div>
  );
}
const LegIcon = ({ leg }: { leg: PairLeg }) => (leg === "out" ? <Clock {...iconProps} size={16} /> : <Repeat {...iconProps} size={16} />);

// "הלוך | חזור" under a paired leg's title (spec §5.3), in the look of a new
// ride's map switch: this leg, and a link to the other one's editor. Each leg is
// saved on its own.
function LegSwitch({ leg, partnerId }: { leg: PairLeg; partnerId: string }) {
  const here = { leg, href: null };
  const there = { leg: otherLeg(leg), href: `/routes/${partnerId}` };
  // The outbound first.
  const legs = leg === "out" ? [here, there] : [there, here];
  return (
    <nav className="map-leg-switch" aria-label="הלוך וחזור">
      {legs.map((item) =>
        item.href ? (
          <Link key={item.leg} href={item.href}><LegIcon leg={item.leg} /> {legLabel(item.leg)}</Link>
        ) : (
          <span key={item.leg} className="active" aria-current="page"><LegIcon leg={item.leg} /> {legLabel(item.leg)}</span>
        ),
      )}
    </nav>
  );
}

// The days line in section 5: the return (or the other direction) runs when its route does [Q1].
function sameDaysLine(kind: EditableRoute["kind"], weekdays: number[], date: string | null) {
  if (kind === "one_time") return `באותו תאריך: ${date ? formatRideDate(date) : "התאריך שתבחרי למעלה"}`;
  const days = [...weekdays].sort().map((d) => WEEKDAY_LETTERS[d]).join(" ");
  return `באותם ימים: ${days}${date ? ` · החל מ${formatRideDate(date)}` : ""}`;
}
