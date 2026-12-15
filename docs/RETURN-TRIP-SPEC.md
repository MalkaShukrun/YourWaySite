# Return trips — draft specification

*Status: **implemented** (migration `0055_return_trips.sql`, 2 Dec 2026), except the optional announcement card (§7.6). Before running 0055 on the live database, run `supabase/snippets/return_trip_pairs_dry_run.sql` and review its list (§10.1). References like **[Q#]** point to the decision in §11.*

*Implementation notes, where it differs in form from the text below:* removing a route goes through a new `remove_route(p_route_id, p_with_partner)`; the pair's integrity (one outbound and one return, same driver, other groups, return later) is checked by a trigger on every change, so editing a leg needs no change to `save_route` itself; the auto-link is a maintenance function, `link_obvious_route_pairs()`, run once by the migration; `get_ride` also returns the partner's places; `driver_rides` also returns `partner_route_id` and `partner_cancellable`.*

- **Goal 1:** a driver defines the return trip while creating the ride, in the same editor and the same save.
- **Goal 2:** a passenger books the outbound and the return together, in one step.
- **Fixed:** outbound and return stay **two separate rides**, each with its own card everywhere (search, my rides, my routes, dashboard), its own seats, bookings, cancellations and charges.
- **Written against:** migrations 0001–0054, `docs/SPECIFICATION.md` of 29 Nov 2026.

---

## 1. Today

- A driver who goes and comes back publishes **two unrelated routes**: one in the group A ← B and one in the reverse group B ← A. The app doesn't know they belong together.
- Groups are directional origin–destination pairs; most come with a reverse group (the starter groups did), but nothing guarantees it, and each can be hidden separately.
- `routes.return_time` exists since 0002 ("null = flexible return") but the editor never sends it and no screen shows it — it is always null. **It is dropped**, not reused (§9.4).
- A passenger who wants both directions books twice, from two ride pages. Admin stats already count "out and back" as two passengers (0044, 0054).

## 2. Concepts

| Term | Meaning |
|---|---|
| **Leg** | One of the two routes of a pair: **outbound** (“הלוך”) or **return** (“חזור”). Each leg is an ordinary route — same table, same rules, same lock. |
| **Pair** | An outbound and a return route of the same driver, linked. The link is for showing and booking them together; it never changes either route's details. |
| **Standalone route** | A route with no partner — every route today. Behaves exactly as now. |

**Principle:** after it's created, each leg is its own route. Every existing rule (editing lock, cancel a date, remove, seat limit, charges, emails, alerts) applies to each leg separately. The pair only adds: creating both at once, showing the partner, and booking both at once.

## 3. Data model

### 3.1 `routes` — two new columns

| Column | Type | Meaning |
|---|---|---|
| `pair_id` | `uuid null` | Shared by both legs of a pair. Null = standalone. |
| `leg` | `text null`, `check (leg in ('out','return'))` | Which leg this is. |

- Check: `pair_id` and `leg` are both null or both set.
- Unique index on `(pair_id, leg)` where `pair_id is not null` — at most one outbound and one return per pair.
- Integrity enforced in the functions that set the link (§3.3): both legs have the same driver; the return's group is not the outbound's group.
- **`lock_route` (0037) must ignore `pair_id` and `leg`**, like it ignores `notes` — otherwise linking or unlinking a booked route raises `ROUTE_LOCKED`. Linking never touches anything a passenger booked.

Why a shared `pair_id` rather than `return_route_id` on the outbound: the partner is found the same way from either leg (`same pair_id, other leg`), and there's no foreign-key cycle between two rows.

### 3.2 When a link ends

- **A leg is removed** (`is_active` → false): a trigger clears `pair_id`/`leg` on **both** legs. The remaining leg becomes a standalone route, and can be given a new return (§5.5).
- **The driver unlinks** (§5.6): same, both cleared.
- History rides keep their link (it does no harm and isn't shown).

### 3.3 New and changed database functions

| Function | Change |
|---|---|
| `save_route_pair(p_out jsonb, p_out_stops jsonb, p_return jsonb, p_return_stops jsonb)` **new** | Creates both routes and their stops in **one transaction** (calls the existing `save_route` logic twice), then sets the same new `pair_id` on both. Either failing saves nothing. Validates: return group ≠ outbound group; same kind, days and start/ride date (**[Q1]**); return time later than outbound time (**[Q3]**). Errors: `RETURN_SAME_GROUP`, `RETURN_TIME_ORDER`, plus the usual `STOPS_REQUIRED` etc. prefixed by leg (`RETURN_STOPS_REQUIRED`). |
| `save_route` | Behaviour unchanged. Recreated only to stop writing `return_time` (§9.4). Editing one leg of a pair still goes through it (or `update_booked_route` when booked); for a paired leg it also refuses a time that would put the return at or before the outbound on a shared date (`RETURN_TIME_ORDER`, §5.3). |
| `add_opposite_route(p_route_id uuid, p_route jsonb, p_stops jsonb)` **new** | Creates the opposite direction for an existing standalone route of hers — booked or not, since the existing route isn't changed — and links them. The new route takes the existing one's kind, days and date [Q1]; which one is outbound is decided by time: **the earlier is “הלוך”** [Q3]. Refuses: the route already has a partner (`ALREADY_PAIRED`); it is removed, or a one-time ride that departed or was cancelled for its date (`ROUTE_NOT_FOUND`); the same time as the existing route or the same group (`RETURN_TIME_ORDER`, `RETURN_SAME_GROUP`). |
| `link_routes(p_route_id, p_other_route_id)` **new, [Q7]** | Links two existing standalone active routes of hers. Checks: different groups; same kind; at least one weekday in common (recurring) or the same date (one-time); different times. The earlier is “הלוך”. Errors: `ALREADY_PAIRED`, `CANNOT_LINK` (“אפשר לקשר רק שתי נסיעות שלך מאותו סוג, בקבוצות נסיעה שונות, עם יום נסיעה משותף ובשעות שונות.”). |
| `unlink_route(p_route_id)` **new** | Clears the link on both legs. |
| `book_ride` | Unchanged. Booking both legs calls it once per leg per date, each on its own (**[Q5] decided: book what's possible**), so a full return never stops the outbound from being booked. Each call locks only its own route, as today. |
| `get_ride` (latest: 0027) | Adds the partner for that date: `partner_route_id`, `partner_leg`, `partner_time`, `partner_seats_left`, `partner_available` (active, runs that date, not cancelled, not departed, group visible), `partner_my_booking_id`, `partner_price`. Drop and recreate (result type changes). |
| `search_rides` (latest: 0020) | Adds `leg` and `partner_time` (null when standalone, or when the partner isn't available on that date) for the card's line (§6.1); drops `return_time`. Drop and recreate. |
| `driver_rides` | Adds `leg`, `pair_id` and the partner's time; drops `return_time`. Drop and recreate. |
| `my_bookings` | Adds `leg` and `pair_id`, for the tag and the cancel choice (§6.3). Drop and recreate. |
| Archive trigger **new** | Before a route's `is_active` turns false: clears `pair_id`/`leg` on it and on its partner (§3.2). It doesn't touch the columns that fire the 0018 trigger (`kind, weekdays, ride_date, is_active`) on the partner, so the partner's bookings are untouched. |

Everything stays `security definer`/`invoker` as its counterpart today, with the same `revoke … from anon, public` / `grant … to authenticated`.

## 4. Validation (`lib/validation/route.ts`)

A new `returnSchema` alongside `routeSchema`, used only when the return is on:

| Field | Rule | Message (proposed) |
|---|---|---|
| Group | required, a visible group, ≠ outbound group | “יש לבחור קבוצת נסיעה” / “נסיעת החזור צריכה להיות בכיוון ההפוך” (other direction: “הנסיעה החדשה צריכה להיות בכיוון ההפוך לנסיעה הקיימת”) |
| Time | `TIME_PATTERN`, later than the outbound time (**[Q3]**) | “יש לבחור שעה” / “שעת החזור צריכה להיות אחרי שעת היציאה” (other direction: “השעה צריכה להיות שונה משעת הנסיעה הקיימת”) |

The return's own messages don't name the leg: the editor shows them as “בנסיעת החזור: …”. In the other-direction editor they stand alone, since the new route is the only part she edits.
| Seats | 1–8 | “בין 1 ל־8 מקומות” |
| Price | as outbound | “מחיר לא תקין” |
| Note | ≤ 200 | as today |
| Stops | at least one pickup and one drop-off; names 2–60 | as today, shown under the return's stop lists |

Kind, days and date are not fields of the return: they are the outbound's (**[Q1]**).

## 5. Driver

### 5.1 Creating a ride with its return (`/routes/new`)

The editor keeps sections 1–4 for the outbound (מסלול, מתי, מקומות ומחיר, תחנות איסוף והורדה), and gains **section 5, “נסיעת חזור”**:

- A switch **“יש גם נסיעת חזור”**, **off** by default (**[Q8]**). Off: the editor and the save are exactly as today.
- On, the section shows:
  - **קבוצת נסיעה** — preselected to the exact reverse of the outbound's group (origin and destination swapped). Without one, the group between the same two cities the other way that shares more of the outbound's neighborhoods; when two are equally close, or none exists, or it's hidden, the select is empty and reads “אין מסלול בכיוון ההפוך. יש לפנות למנהלת המערכת.” (when she empties it herself, the hint icon beside “מסלול נסיעה” still says “לא מצאת את המסלול? צרי קשר להוספתו.”). The match uses the route's own places, so it also works for a route whose group was hidden since. She can pick any other visible group (**[Q2] decided**). Changing the outbound group re-selects the reverse, unless she already changed the return's group by hand.
  - A read-only line repeating the days/date: “באותם ימים: א׳ ג׳ ה׳ · החל מ־…” (or “באותו תאריך: …”).
  - **שעת חזור** — required, starts empty (**[Q8]**).
  - **מקומות פנויים**, **מחיר לכל נוסעת** — prefilled with the outbound's values when the switch is turned on, editable (**[Q4]**).
  - **הערות לנוסעות** — prefilled with the outbound's note, editable.
  - The return is laid out like the outbound's sections 1–4: section 5 holds the switch and **מסלול נסיעה** (with the same hint icon); then **“מתי — נסיעת חזור”** (6: the days line in the day picker's place, and the time), **“מקומות ומחיר — נסיעת חזור”** (7: seats, price and note, open) and **“תחנות איסוף והורדה — נסיעת חזור”** (8).
  - **תחנות איסוף / תחנות הורדה** of the return — filled once, when the switch is first turned on, from the outbound **reversed**: the outbound's drop-off stops become the return's pickup stops in reverse order, and its pickups become drop-offs in reverse order, names and pins copied. After that the two lists are independent. A link **“העתקת התחנות מההלוך בסדר הפוך”**, above the return's stops, refills them (asks first if she changed them).
- **Map:** the map panel gets a switch **“הלוך | חזור”** that chooses which leg's stops it shows and places. Pressing the pin button of a return stop switches it to “חזור” by itself. Pins of both legs are limited to their own group's area.
- **Save** (“שמירה”) calls `save_route_pair`. Both legs are published together or nothing is saved; an error names the leg (“בנסיעת החזור: …”). Success: my routes with the toast **“הנסיעה ונסיעת החזור נשמרו ופורסמו”**.

### 5.2 My routes (`/routes`)

- Each leg is its own card, as requested. A paired card shows a tag **“הלוך”** or **“חזור”** beside the kind tag, and a line **“נסיעת חזור ב־17:30”** / **“נסיעת הלוך ב־07:15”**.
- Cards are listed newest first as today; the two legs of a pair share **a row of their own**, outbound first (on the right; on a phone, above) — matched by their link, whatever their places. A standalone card that would leave a gap before a pair moves up to fill it.
- An active card's actions are grouped by topic: “עריכת מסלול” and “שכפול נסיעה”; then a box **“הלוך וחזור”** — on a standalone card **“הוספת נסיעה בכיוון ההפוך”** (§5.5) and **“קישור לנסיעה קיימת”** (§5.5a), on a paired card the partner line and **“ביטול הקישור”** (§5.6); and “הסרת המסלול” last, on its own. In the history and cancelled tabs the partner line is among the card's details.
- Toasts: “הנסיעה ונסיעת החזור נשמרו ופורסמו” (§5.1), “הנסיעה בכיוון ההפוך נשמרה ופורסמה” (§5.5), “הנסיעות קושרו” (§5.5a), “הקישור בוטל” (§5.6).

### 5.3 Editing a leg (`/routes/[id]`)

- Each leg is edited on its own, by the existing rules: fully while nobody booked **that leg**, otherwise only the note and unused stops.
- A paired route's editor shows a switch under its title, “הלוך | חזור” in the look of a new ride's map switch, the outbound first: this leg marked, the other a link to its editor. Under it: “שתי הנסיעות מקושרות, וכל אחת נשמרת בנפרד. שמרי את השינויים לפני המעבר לנסיעת החזור.” The map shows only this leg, captioned “התחנות של נסיעת ההלוך” (or “החזור”).
- Changing the days, date or time of one leg (when it's unbooked) is allowed, and doesn't change the other leg. The pair may then run on different days; booking both is offered only on dates both run (§6.2).
- The time order stays: saving a leg with a time that puts the return at or before the outbound is refused — “נסיעת החזור צריכה לצאת אחרי נסיעת ההלוך. כדי לשנות את הסדר, בטלי קודם את הקישור.” — so the “הלוך”/“חזור” tags always match the clock.

### 5.4 Copying (“שכפול נסיעה”)

- Copying a leg of a pair opens the new-route editor with the **outbound** filled from the outbound leg and section 5 switched **on** and filled from the return leg (whichever card she copied from). She can turn the return off.
- Copying a standalone route works as today, return off.

### 5.5 Adding the opposite direction to an existing route

- **“הוספת נסיעה בכיוון ההפוך”** opens `/routes/new?opposite=<id>`: the editor shows the existing route's details read-only (sections 1–4, faded, like a locked route) and section 5 — here titled **“הנסיעה בכיוון ההפוך”** — on and prefilled as in §5.1.
- The new route may be **earlier or later** than the existing one: if she already has the evening ride, she can add the morning one. The earlier becomes “הלוך”, the later “חזור”.
- Save calls `add_opposite_route`. The existing route and its bookings are untouched. Toast: “הנסיעה בכיוון ההפוך נשמרה ופורסמה”.
- Not offered for a route that departed, was cancelled for its date (one-time), or already has a partner. Why: a pair exists so passengers can book both directions together. A one-time ride that departed or was cancelled can't be booked any more, so linking a new ride to it would give nobody anything; she publishes the other direction as an ordinary new ride (“מסלול חדש” or “שכפול נסיעה”). Recurring routes never depart as a whole, so they always get the button. A route that already has a partner would need two partners; she unlinks first (§5.6).

### 5.5a Linking two existing routes (“קישור לנסיעה קיימת”)

- On a standalone active card, beside §5.5. Opens a short list of her routes that can be linked to it (`link_routes` checks), each shown as on its card. The route going the other way is already chosen when it's clear — the only candidate, or the only one whose group is the reverse (as in §5.1); with two such routes nothing is chosen. Choosing one and confirming links them; nothing else changes. With none: “אין לך נסיעה מתאימה לקישור — אפשר להוסיף נסיעה בכיוון ההפוך.”

### 5.6 Unlinking

- **“ביטול הקישור”**, with the pop-up “לבטל את הקישור בין ההלוך לחזור?”, naming both legs, and “שתי הנסיעות יישארו מפורסמות, כל אחת בנפרד.” (docs/CANCELLATION-SPEC.md #7). Nothing else changes; existing bookings on both stay.

### 5.7 Removing a leg (“הסרת המסלול”)

- On a paired card the confirmation pop-up (docs/CANCELLATION-SPEC.md #6) adds a choice: **“להסיר גם את נסיעת החזור”** (or “ההלוך”), **unchecked** (**[Q6]**, changed 14 Dec 2026). Not offered when the partner can't be removed (a one-time ride that already departed, F2).
- Checked: both routes are removed, each by today's rules (upcoming bookings cancelled, one email per passenger listing all her cancelled dates — F1).
- Unchecked: only that leg is removed; the other becomes standalone (§3.2).

### 5.8 Weekly dashboard (`/dashboard`)

- Each leg stays its own ride card. Paired cards get the “הלוך”/“חזור” tag.
- **Cancel a date** (“ביטול הנסיעה לתאריך זה בלבד”) on a leg whose partner runs that same date, isn't cancelled and hasn't departed: the confirmation pop-up (docs/CANCELLATION-SPEC.md #4) adds **“לבטל גם את נסיעת החזור באותו יום”**, **unchecked** (**[Q6]**, changed 14 Dec 2026). Each cancelled leg follows D2 (passengers marked, emails, never charged).
- Adding a passenger by hand stays per leg (**[Q9]**).
- The daily passenger email (D7) is unchanged: each leg is listed as its own ride.

## 6. Passenger

### 6.1 Search (`/`)

- No change to what's found or how it's filtered: each leg is found by its own direction, as two separate cards.
- A card of a paired route adds one line: **“נסיעת חזור ב־17:30”** (on an outbound card) or **“נסיעת הלוך ב־07:15”** (on a return card), when the partner is available (runs, not cancelled, not departed, group visible) on at least one of the card's dates. The link is the card's usual “לפרטים והרשמה”.
- When both legs are in the results, their cards stay side by side, the outbound always first and the return right after it, whichever has passengers. The pair is placed as one among the cards: full when both legs are full, empty when neither has a passenger, partly booked otherwise; pairs and cards placed alike go by the driver's name, then date and time. `search_rides` returns each route's `pair_id` for this (0056).

### 6.2 Ride page (`/ride/[id]?date=`) — booking both

When the ride is a leg of a return trip *(changed 15 Dec 2026)*:

- **Dates (recurring):** every date chip, chosen or not, booked or full, says how the partner stands that day: **“עם חזור”** where it can be booked, else **“החזור מלא”**, **“בלי חזור”** or **“רשומה לחזור”**. A date where this leg is bookable but the partner isn't (doesn't run, full, cancelled, departed, or she's already booked on it) **stays selectable**; choosing it books this leg only. **[Q5] decided: book what's possible.**
- A card appears **under the stop choice and above the total** **while a chosen date has the partner running** (with room, or full). Its switch can be turned on only while a chosen date has room on the partner. When the chosen dates' partner is full, the switch is shown **disabled**. Choosing dates updates it at once; whenever it can't be turned on, it turns off, so it's off again when it can.
- Switch **“להירשם גם לנסיעת החזור”** (or “גם לנסיעת ההלוך” on a return page), **off** by default, with the partner's time (on the first chosen date with room, else the first it runs on) and price: “חזור ב־17:30 · ₪15”.
- On, it opens the partner's own **pickup and drop-off choice** (same component as the leg's). Defaults: the partner stop whose name matches the stop she picked on this leg the other way round (her drop-off here → pickup there, and vice versa); otherwise the first.
- **One-time ride:** a single date, so no chips; the card is shown when the partner runs on it, and its switch is enabled only when the partner has room.
- **Before she submits**, the summary says what will be booked, so nothing is a surprise: “הלוך וחזור ב־3 ימים · רק הלוך ב־1 יום (ג׳ 3.12 — החזור מלא)”.
- **Total:** the sum of what will actually be booked: each chosen date's leg price, plus the partner's price on the dates the partner is available.
- **Button:** “הרשמה להלוך וחזור” / “הרשמה ל־N ימים”.
- Submit books, for each chosen date, this leg and (where available) the partner, **each on its own** with `book_ride`. One failing never undoes the other. Results:
  - Everything booked: my rides with **“הנסיעות נוספו לנסיעות שלי”** (today's “הנסיעה נוספה לנסיעות שלי” stays when only one booking was made).
  - Something failed (a seat taken in the meantime): she stays on the page with a list of what was and wasn't booked, per date and leg, e.g. “נרשמת ל־5 מתוך 6 נסיעות. לא נרשמת ל: ג׳ 3.12 חזור — הנסיעה התמלאה”. As in C4, the successful ones stay booked; she can cancel any of them in my rides.
- **Already booked on this leg:** booked dates show “רשומה” (or “את רשומה לנסיעה”) as today. When on at least one of them the partner is available and she isn't booked on it, a link **“להרשמה גם לנסיעת החזור ←”** (or “ההלוך”) opens the partner's ride page at the first such date. Booking the partner alone is the ordinary C3/C4 flow.
- **Her own ride (B6):** the chips as above; the card is shown, disabled, when the partner runs on the date she's viewing.
- The map shows this leg's stops; with the switch on, a second small map isn't added — the partner's stops are listed by name only (**keeps the page light**).

### 6.3 My rides (`/my-rides`)

- Each booking stays its own row (one per leg per date), with the “הלוך”/“חזור” tag when the route is paired.
- **Cancelling** a booking whose same-date partner booking she also holds: the confirmation pop-up (docs/CANCELLATION-SPEC.md #1) adds **“לבטל גם את ההרשמה לנסיעת החזור באותו יום”** (or “ההלוך”), **unchecked**: only the leg she pressed is cancelled unless she checks it. Each cancelled booking follows E1 (emails to her and to the driver, seat-alert trigger). If only the first goes through, my rides reloads with “ההרשמה לנסיעה אחת בוטלה, אבל ההרשמה לנסיעה השנייה לא בוטלה: …” and the reason; the remaining booking stays in the list.
- Driver cancelled one leg only: that row shows “הנהגת ביטלה את הנסיעה” as today; the other leg's row is unaffected and she may cancel it herself.

### 6.4 Payments, emails, alerts

- **Payments:** each leg is its own charge, as today when both are booked separately.
- **Booking email:** both bookings are queued as two `booked` rows. Checked in the code: the 5-minute run groups waiting rows per recipient and kind, across routes (`claim_ride_emails`, 0043/0047; `ride-emails.ts`), so she gets **one** “נרשמת ל־N נסיעות” listing each leg with its own route, time, stops and price. Only if a run happens to fall between the two bookings does she get two emails — acceptable, no change.
- **Cancellation emails:** cancelling both (§6.3) is likewise one email to her and one to the driver.
- **Subject lines for a round trip.** When **every** ride in an email comes in outbound-and-return pairs of the same date (both legs of one pair, same date), the subject says so; otherwise today's subject stays as it is:

  | Email | Today | Round trip, one date | Round trip, several dates |
  |---|---|---|---|
  | Booked (`booked`) | “נרשמת ל־2 נסיעות” | “נרשמת להלוך וחזור: ג׳ 3.12, 07:15” | “נרשמת להלוך וחזור ל־3 ימים” |
  | She cancelled (`cancelled`) | “ההרשמה ל־2 נסיעות בוטלה” | “ההרשמה להלוך וחזור בוטלה: ג׳ 3.12, 07:15” | “ההרשמה להלוך וחזור ל־3 ימים בוטלה” |
  | Driver cancelled (`ride_cancelled`) | “הנהגת ביטלה 2 נסיעות שנרשמת אליהן” | “הנהגת ביטלה את ההלוך והחזור: ג׳ 3.12, 07:15” | “הנהגת ביטלה את ההלוך והחזור ל־3 ימים” |

  - The date and time are the outbound's.
  - The intro line follows the subject: “ההרשמה שלך להלוך וחזור נקלטה:”, “ביטלת את ההרשמה להלוך וחזור, והמקומות התפנו:”, “הנהגת ביטלה את ההלוך והחזור שנרשמת אליהם, ולא תחויבי עליהם:”.
  - The body is unchanged: each leg is still listed on its own, with its route, time, stops and price.
  - The driver's “נוסעת ביטלה הרשמה” email (`passenger_cancelled`) keeps today's subject: it can mix several passengers.
  - Needs: `claim_ride_emails` adds each ride's `pair_id` and `leg` to the email payload (recreated in migration 0055), and `ride-emails.ts` picks the subject from them. Unit tests for the subject rule (pair on one date, pairs on several dates, a pair plus an unrelated ride → today's subject, two legs on different dates → today's subject).
- **Ride alerts (C10):** unchanged. Each new leg is a newly published route and matches alerts in its own direction. Seat alerts per leg.

## 7. Rides already published

1. **Nothing changes by itself on any existing route or booking.** All existing routes start standalone. Their details, bookings, history and payments are untouched; the migration only adds columns.
2. **Automatic linking of obvious pairs** (**[Q7] decided: yes**): the migration links two routes when **all** of these hold, and the match is unique on both sides:
   - same driver, both active, and the one-time ones not departed and not cancelled for their date;
   - their groups are exact reverses (A ← B and B ← A);
   - same kind; recurring: the **same set of weekdays**; one-time: the **same date**;
   - each has exactly one such candidate (so a driver with two morning routes and one evening route is skipped).
   - different departure times; the earlier is the outbound.
   - Before running, a read-only query lists the pairs it would link (and the skipped ambiguous ones) for review.
3. **Everything else** stays standalone. The driver can:
   - **link** two of her routes herself (§5.5a) — **[Q7]**;
   - **add the opposite direction** to a standalone route (§5.5), including a booked one, earlier or later;
   - **unlink** a wrongly linked pair (§5.6).
4. Linking a route that has bookings is allowed: it doesn't change anything a passenger booked (lock exclusion, §3.1). Passengers already booked on both legs simply see both rows tagged “הלוך”/“חזור”.
5. **History** (departed one-time rides, past bookings) is not linked.
6. A one-time **announcement card** in driver mode (like the existing “חדש!” cards): “**חדש!** אפשר להגדיר נסיעת חזור כבר ביצירת הנסיעה, ולנוסעות להירשם להלוך וחזור יחד.” (**optional**).

## 8. Edge cases

| Case | Behaviour |
|---|---|
| Reverse group doesn't exist | Return group select empty with the contact hint; she picks another group or asks an admin. |
| Return group hidden later | As today: the return can't be found or booked; the outbound page doesn't offer it (`partner_available` false). |
| Partner leg removed while the ride page is open | This leg is booked; the partner fails and is listed: “חזור — הנסיעה אינה זמינה יותר (בוטלה או שכבר יצאה).” |
| Outbound departed, return hasn't (same day) | The return page doesn't offer the outbound (it's not available); booking the return alone works. |
| Two passengers take the last seats on opposite legs at once | Each booking locks only its own route, as today (C5): no overbooking. Whoever is second on a leg gets that leg's “full” in her result list and keeps the other leg. |
| Pair edited so the legs share no dates | Booking both is never offered; the line on the search card disappears; each leg works alone. |
| Driver adds a guest | Per leg, as today. |
| Seat counts differ between legs | Fine — each leg has its own seats. |

## 9. Other notes

1. **Admin and public stats** count routes; a pair is two routes, as today when drivers publish both directions separately. No change (0049, 0054).
2. **Smart search, recent searches:** unchanged.
3. **Terms/privacy text:** no change needed.
4. **`routes.return_time`:** legacy, always null, unused. **Dropped in the same migration** [Q10] — first checking it's null on every row (the migration stops and changes nothing otherwise). Everything that reads or writes it changes with it: `save_route`, `search_rides`, `get_ride`, `driver_rides` (all recreated anyway), and in the app `ROUTE_COLUMNS` in `lib/driver/data.ts`, `DriverRide`/`DriverRoute` in `lib/driver/types.ts` and `RideSummary` in `lib/rides/types.ts`.
5. **Hebrew wording** stays in the feminine voice; every label above is a proposal to approve.

## 10. Work plan (after agreement)

1. **Dry run** — a read-only query on the live data listing the pairs the auto-link would make and the ones it skips, for you to review before the migration runs.
2. **Migration 0055** — columns, lock exclusion, archive trigger, new and changed functions, `return_time` drop, auto-link. Then regenerate `supabase/setup.sql` (generated from all migrations) and add 0055 to the README's run list.
3. **Driver** — validation, `saveRoutePair` / `addOppositeRoute` / `linkRoutes` / `unlinkRoute` actions, editor section 5 and map switch, my-routes cards, remove and cancel-date confirmations, dashboard tags.
4. **Passenger** — `bookRide` extended to book the partner leg too, ride-page partner card, date chips, search card line, my-rides tags and cancel choice; round-trip email subjects (§6.4).
5. **Tests** — integration (`routes`, `booking`, `cancellations`, `removing-routes`, `ride-emails`: pair creation atomicity, lock exclusion, booking both with one leg full, unlink on removal, auto-link criteria); unit (return schema, reversed-stops fill, default stop matching); e2e (`driver-routes`, `search-and-booking`, `my-rides-and-payments`).
6. **Docs** — `SPECIFICATION.md` B1, B2, B4, F1, D2, C1–C4, E1, A7 and new scenarios (B7 add the opposite direction, B8 link/unlink, C12 book both); `text-map.md` with every new label.

## 11. Decisions

| # | Question | Decision |
|---|---|---|
| **Q1** ✅ | Does the return always run on the **same days / date** as the outbound? | **Decided: yes.** Different days → a standalone route, or edit the leg later while unbooked. |
| **Q2** ✅ | Return group: forced reverse of the outbound, or any group? | **Decided: preselect the reverse; she can change it to any visible group** (e.g. out from רמה ג, back to רמה א). |
| **Q3** ✅ | Must the return leave **later the same day**? | **Decided: yes.** Overnight returns stay two standalone routes. |
| **Q4** ✅ | Seats and price of the return: separate fields, or always the outbound's? | **Separate, prefilled** from the outbound. |
| **Q5** ✅ | Booking both: per date **both-or-neither**, or book what's possible? | **Decided: book what's possible**, with a summary of what will be booked before she submits (§6.2). |
| **Q6** ✅ | Removing a leg / cancelling a date: also the partner by default? | **Offer it, unchecked** (changed 14 Dec 2026; first decided checked by default, since a passenger booked on both would otherwise be left with one). Checked, one quick confirmation also cancelled the other leg; now the driver adds it herself, as the passenger does (docs/CANCELLATION-SPEC.md decision 6). |
| **Q7** ✅ | Existing routes: auto-link obvious pairs in the migration, and a “link existing route” action for the rest? | **Decided: yes to both**, after a review of the dry-run list. |
| **Q8** ✅ | Defaults: return switch off for a new ride? Return time empty or suggested? | **Off; time empty** (no guess). |
| **Q9** ✅ | Driver adding a guest: offer “also on the return”? | **Not now**; per leg as today. |
| **Q10** ✅ | Drop the legacy `return_time` column in this migration? | **Yes** (§9.4). |
