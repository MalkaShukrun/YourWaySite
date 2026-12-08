import { z } from "zod";
import { ISO_DATE_PATTERN, TIME_PATTERN } from "@/lib/validation/patterns";

// Matches the stops_label check in supabase/migrations/0015.
export const STOP_LABEL_MAX = 60;
export const STOP_LABEL_EMPTY = "יש לתת שם לתחנה";

const routeStopSchema = z.object({
  // "" for a stop added in the editor, not saved yet.
  id: z.union([z.literal(""), z.uuid()]),
  kind: z.enum(["pickup", "dropoff"]),
  label: z
    .string()
    .trim()
    .min(1, { error: STOP_LABEL_EMPTY, abort: true })
    .min(2, "שם התחנה צריך להכיל לפחות 2 תווים")
    .max(STOP_LABEL_MAX, `עד ${STOP_LABEL_MAX} תווים בשם התחנה`),
  // Marking the stop on the map is optional.
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
});

// Matches the routes_notes_length check in the database.
export const NOTES_MAX = 200;

// Optional free text for passengers.
const notesSchema = z.string().trim().max(NOTES_MAX, `עד ${NOTES_MAX} תווים בהערות`);

// Every route needs somewhere to get on and somewhere to get off.
function requireBothKinds(stops: { kind: "pickup" | "dropoff" }[], ctx: z.RefinementCtx) {
  if (!stops.some((s) => s.kind === "pickup")) {
    ctx.addIssue({ code: "custom", path: ["stops"], message: "יש להוסיף לפחות תחנת איסוף אחת" });
  } else if (!stops.some((s) => s.kind === "dropoff")) {
    ctx.addIssue({ code: "custom", path: ["stops"], message: "יש להוסיף לפחות תחנת הורדה אחת" });
  }
}

const seatsSchema = z.string().regex(/^[1-8]$/, "בין 1 ל־8 מקומות");
const priceSchema = z.string().regex(/^\d{1,4}(\.\d{1,2})?$/, "מחיר לא תקין");

const routeFields = z.object({
  groupId: z.uuid("יש לבחור קבוצת נסיעה"),
  kind: z.enum(["recurring", "one_time"]),
  weekdays: z
    .array(z.number().int().min(0).max(6))
    .refine((days) => new Set(days).size === days.length, "יום נבחר פעמיים"),
  rideDate: z.string(),
  outTime: z.string().regex(TIME_PATTERN, "שעה לא תקינה"),
  seats: seatsSchema,
  price: priceSchema,
  notes: notesSchema,
  stops: z.array(routeStopSchema),
});

function routeChecks(v: z.infer<typeof routeFields>, ctx: z.RefinementCtx) {
  if (v.kind === "recurring" && v.weekdays.length === 0) {
    ctx.addIssue({ code: "custom", path: ["weekdays"], message: "יש לבחור לפחות יום אחד" });
  }
  // One-time: the ride's date. Recurring: the first date it runs.
  if (!ISO_DATE_PATTERN.test(v.rideDate)) {
    ctx.addIssue({ code: "custom", path: ["rideDate"], message: "יש לבחור תאריך" });
  }
  requireBothKinds(v.stops, ctx);
}

// Route & recurring ride setup (SRS §5.1).
export const routeSchema = routeFields.superRefine(routeChecks);

export type RouteValues = z.infer<typeof routeSchema>;

// The only changes a booked route takes: its note, and its full list of stops —
// new ones added, and saved ones nobody chose renamed, moved or removed
// (0048_edit_unused_stops.sql). A stop a booking uses must come back as it was.
export const routeUpdateSchema = z
  .object({
    notes: notesSchema,
    stops: z.array(routeStopSchema),
  })
  .superRefine((v, ctx) => requireBothKinds(v.stops, ctx));

export type RouteUpdateValues = z.infer<typeof routeUpdateSchema>;

// ─── Return trips (docs/RETURN-TRIP-SPEC.md §4) ─────────────────────────────

// The return leg of a new ride, or the other direction of an existing route.
// Its kind, days and date are the outbound's [Q1], so they aren't fields here.
// Its messages don't name the leg: the editor adds "בנסיעת החזור:" to a
// return's, and the other direction is the only part she edits there.
export const returnSchema = z
  .object({
    groupId: z.uuid("יש לבחור קבוצת נסיעה"),
    outTime: z.string().regex(TIME_PATTERN, "יש לבחור שעה"),
    seats: seatsSchema,
    price: priceSchema,
    notes: notesSchema,
    stops: z.array(routeStopSchema),
  })
  .superRefine((v, ctx) => requireBothKinds(v.stops, ctx));

export type ReturnValues = z.infer<typeof returnSchema>;

export const RETURN_SAME_GROUP = "נסיעת החזור צריכה להיות בכיוון ההפוך";
export const RETURN_TIME_ORDER = "שעת החזור צריכה להיות אחרי שעת היציאה";
export const OPPOSITE_SAME_GROUP = "הנסיעה החדשה צריכה להיות בכיוון ההפוך לנסיעה הקיימת";
export const OPPOSITE_SAME_TIME = "השעה צריכה להיות שונה משעת הנסיעה הקיימת";

// "pair": a new ride and its return, which leaves later the same day [Q3].
// "opposite": the other direction of an existing route, earlier or later (§5.5).
export type ReturnMode = "pair" | "opposite";

type Outbound = { groupId: string; outTime: string };

// The return against its outbound: another group, and a later time (or, for
// the other direction of an existing route, just another time).
export function returnIssues(out: Outbound, ret: Outbound, mode: ReturnMode) {
  const issues: { path: "groupId" | "outTime"; message: string }[] = [];
  if (ret.groupId === out.groupId) {
    issues.push({ path: "groupId", message: mode === "pair" ? RETURN_SAME_GROUP : OPPOSITE_SAME_GROUP });
  }
  const [o, r] = [out.outTime.slice(0, 5), ret.outTime.slice(0, 5)];
  if (mode === "pair" ? r <= o : r === o) {
    issues.push({ path: "outTime", message: mode === "pair" ? RETURN_TIME_ORDER : OPPOSITE_SAME_TIME });
  }
  return issues;
}

// Loose: checked by returnSchema only when the return is on.
const looseReturn = z.object({
  groupId: z.string(),
  outTime: z.string(),
  seats: z.string(),
  price: z.string(),
  notes: z.string(),
  stops: z.array(routeStopSchema.extend({ label: z.string() })),
});

// The route editor's form: the route, and section 5 — the return (spec §5.1),
// or the other direction of an existing route (§5.5).
export function routeFormSchema(mode: ReturnMode) {
  return routeFields.extend({ hasReturn: z.boolean(), ret: looseReturn }).superRefine((v, ctx) => {
    routeChecks(v, ctx);
    if (!v.hasReturn) return;
    const ret = returnSchema.safeParse(v.ret);
    if (!ret.success) {
      for (const issue of ret.error.issues) ctx.addIssue({ code: "custom", path: ["ret", ...issue.path], message: issue.message });
      return;
    }
    for (const issue of returnIssues(v, ret.data, mode)) ctx.addIssue({ code: "custom", path: ["ret", issue.path], message: issue.message });
  });
}

export type RouteFormValues = z.infer<ReturnType<typeof routeFormSchema>>;
