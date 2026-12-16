# YourWay — System specification

*How the ride-sharing app behaves today, written from the code: every rule the screens and the database enforce, and what the driver and the passenger each see in each situation.*

- **Source:** the `YourWaySite` code and database migrations 0001–0054
- **As of:** 29 November 2026
- **Interface language:** Hebrew; labels below are quoted as they appear on screen

**Contents**

1. [Overview](#1-overview)
2. [Core concepts and rules](#2-core-concepts-and-rules)
3. [Screens and where things appear](#3-screens-and-where-things-appear)
4. [Scenarios](#4-scenarios) (46): [A. Accounts and access](#a-accounts-and-access) · [B. Publishing routes](#b-publishing-routes) · [C. Finding and booking a ride](#c-finding-and-booking-a-ride) · [D. The driver's day](#d-the-drivers-day) · [E. A passenger cancels](#e-a-passenger-cancels) · [F. Removing routes](#f-removing-routes) · [G. After the ride](#g-after-the-ride) · [H. Admin](#h-admin) · [I. Support and errors](#i-support-and-errors)
5. [Who sees what](#5-who-sees-what)
6. [Booking and ride states](#6-booking-and-ride-states)
7. [Messages reference](#7-messages-reference)
8. [Not in the system](#8-not-in-the-system)

## 1. Overview

YourWay connects women who drive regular or one-off trips with women looking for a ride on the same route. Drivers publish routes with their own pickup and drop-off stops. Passengers search, pick a date and stops, and book a seat in one click. Payment happens outside the app; each passenger keeps her own record of what she paid.

### Who uses it

| Role | What she does | Home screen after sign-in |
|---|---|---|
| **Passenger** | Searches rides, books seats, cancels, tracks payments. | Ride search, `/` |
| **Driver** | Publishes routes, sees each day's passengers, cancels a date, adds passengers by hand. | Same account; switches to driver mode |
| **Admin** | Everything above, plus creating and managing ride groups (origin → destination pairs) and the list of places they go between, giving out personal sign-in codes and seeing the site-wide totals. | Group management, `/admin/groups` |

There is one account type. Any signed-in user can act as a passenger or as a driver. Being an admin is a flag on the profile; it is set in the database for the owner's account and can't be set from the app.

### Modes

The interface has a passenger mode and a driver mode, each with its own menu. Opening a driver page (`/dashboard`, `/routes`) switches to driver mode; opening a passenger page switches back. The profile and group pages belong to both, and keep whichever mode was used last. That last mode is remembered in the browser, not on the account.

| Mode | Menu items |
|---|---|
| Passenger | “מציאת נסיעה” (search) · “הנסיעות שלי” (my rides) · “מעקב תשלומים” (payments) |
| Driver | “לוח נהגת שבועי” (weekly dashboard) · “המסלולים שלי” (my routes) |
| Both | “ההתראות שלי” (my alerts, C11) · “הפרופיל שלי” (profile) · “ניהול קבוצות” (admins only) |

On phones the menu becomes a bottom tab bar with short labels.

At the bottom of the menu, cards announce the emails of the current mode. Passenger mode, one card for the ride emails (A7): “**חדש!** מעכשיו תקבלי מייל כשאת נרשמת לנסיעה או מבטלת, וכשהנהגת מבטלת נסיעה שלך. אפשר להפסיק בפרופיל.” Driver mode, two cards: the daily passenger email (D7), “**חדש!** קבלי התראות במייל על הנוסעות שלך, בתזמון שאפשר להתאים בפרופיל.”, and under it the ride emails (A7), “**חדש!** מעכשיו תקבלי מייל כשנוסעת מבטלת הרשמה לנסיעה שלך. אפשר להפסיק בפרופיל.” Each opens the profile. On phones, where the menu is a tab bar, one pulsing bell in the top bar stands for them all.

## 2. Core concepts and rules

### Ride groups

A ride group is an origin–destination pair, such as “בית שמש, רמה ג ← ירושלים, הר חוצבים”. Both ends come from one list of places that admins keep; each place is a city and a neighborhood or area inside it (migrations 0038–0040). A card that shows one place at a time (search results, the ride page, admin's place list) shows its city with its neighborhood on the line under it; a route (“origin ← destination”, on ride cards and rows) shows each place on one line as “city, **neighborhood**”; dropdowns show “city, neighborhood”. The neighborhood is always in bold. Only admins create groups. Every route belongs to one group, and passengers search by the places at either end (C1). Each known city has a map area, and some places a smaller one of their own, so a driver marking stops on the map can't place a pin far outside the route's region.

### Routes

- **Recurring route** (“מסלול קבוע”): runs on chosen weekdays, Sunday to Friday, from a start date onward.
- **One-time ride** (“נסיעה חד־פעמית”): runs on a single date, which can be any day including Saturday.
- Each route has a departure time, 1–8 seats, a price per passenger (up to 4 digits, 2 decimals), an optional note of up to 200 characters, and at least one pickup stop and one drop-off stop.
- Stop names are 2–60 characters. Marking a stop on the map is optional; a stop can have just a name.
- **A route nobody has booked can be edited in full** — its group, type, days, date, time, seats, price, note and stops (rename, move, remove, add).
- **A booked route can't be edited.** Once any passenger has booked it — on any date, past or future, including a booking later cancelled — its group, days, date, time, seats, price and existing stops are fixed. The only changes allowed are adding more stops and editing the note. To change anything else, the driver duplicates the ride (F2), changes the copy, and then removes the original route.
- A removed route can't be restored.

### Return trips

- **A pair** links two routes of the same driver: the **outbound** (“הלוך”, the earlier) and the **return** (“חזור”, the later). Each leg stays its own route everywhere — its own card, seats, bookings, cancellations and charges; every rule above applies to each leg separately.
- The return runs on the outbound's days and date, in another group, and leaves later the same day. Editing a leg may later change its days; booking both is then offered only on dates both run. A leg's time can't be moved to or past its partner's while they're linked.
- Removing a leg unlinks both: the other leg stays published as a standalone route. Linking or unlinking never changes anything a passenger booked.
- Details: `docs/RETURN-TRIP-SPEC.md`, `0055_return_trips.sql`.

### Rides and dates

A ride is one route on one date. A recurring route produces a ride on each of its weekdays. All times are Israel time (Asia/Jerusalem); a ride's departure is its date plus the route's time. Once that moment passes, the ride has **departed**, and several things change: it leaves search, it can no longer be booked or cancelled, and it moves to history.

> Per-date departure times are gone. A ride always leaves at its route's time. Times that drivers changed for a single date before this was removed were cleared by migration 0025.

### Bookings

- A booking is one passenger, one ride (route and date), one pickup stop and one drop-off stop.
- A passenger can book several dates of a recurring route at once, with the same stops on each.
- Bookings stop exactly at the seat limit. There's no waiting list and no overbooking.
- A passenger can't book the same ride twice, and a driver can't book her own ride.
- A booking keeps the route's price at the time it was made.
- A booking is either **active** or **cancelled**. There's no late-cancellation status (removed by migration 0026).
- **Guest bookings:** a driver can add a passenger by hand with a name, a phone and stops. The booking holds those details only, is never linked to any account, and only the driver sees it.

### Cancellation by date

A driver can cancel a single date of a route (“ביטול הנסיעה לתאריך זה בלבד”) until that ride departs. The rest of the schedule is untouched. A cancelled date can't be restored. Bookings on that date stay on record but are shown as cancelled by the driver, and are never charged.

### Cancel, remove and delete buttons

*Full detail in `docs/CANCELLATION-SPEC.md` (13 Dec 2026).*

Every action that cancels, removes or deletes something saved uses one button and one pop-up, in the same words everywhere.

- **Verbs:** “ביטול” when something planned or running stops (a booking, an alert, a ride date, the link between two legs). “הסרה” when something is taken off a list (a passenger the driver added, a route, a personal-code address). “מחיקה” when something is erased (a group, a place, recent searches).
- **The button:** the same shape as “עריכה” (white, bordered), with red text and no icon. Its label names what it acts on: “ביטול ההרשמה”, “ביטול ההתראה”, “ביטול הנסיעה לתאריך זה בלבד”, “הסרת הנוסעת”, “הסרת המסלול”, “ביטול הקישור”, “מחיקת הקבוצה”, “מחיקת המקום”, “הסרת הכתובת”. It shows only where the action is possible.
- **The pop-up**, always, over the page:
  - the question as its title, “ל<verb> את <object>?”;
  - the item it acts on, in a box: a bold line (the route, the passenger, the group, the address) and its details (date and departure time, schedule, an alert's dates and times);
  - a sentence on the consequence where there is one (“אי אפשר להחזיר אותה.”), then a warning, then a checkbox, each only where the place has one (always in this order);
  - “כן, לבטל” / “כן, להסיר” / “כן, למחוק” (red, like the button), which acts, and “חזרה”, which changes nothing.
- **Behavior:**
  - Focus starts on “חזרה” and stays inside the pop-up. Esc, “חזרה” or a click outside closes it and puts focus back on the button.
  - While it works, the confirm button reads “מבטל...” / “מסיר...” / “מוחק...”, and nothing in the pop-up can be pressed or closed.
  - Success closes it with a toast (“ההרשמה בוטלה”, “המסלול הוסר”, “הקבוצה נמחקה”, …) and updates the page.
  - An error shows a toast and returns to the button.
- **Return trips:** the other leg is offered as a checkbox in the pop-up, always unchecked: cancelling a date, removing a route, and for the passenger “לבטל גם את ההרשמה לנסיעת ה<other leg> באותו יום”.
- **Telling passengers:** cancelling a date and removing a route say to update the passengers only when some are booked on what would be cancelled or removed.
- **Not cancellations** (no pop-up): “ניקוי” in the search and the date field, the ✕ in smart search, “הסרת הרכב” (saved with the form), and hiding a group. The ✕ beside a recent search (C9) deletes, but one search per press, so it has no pop-up either.
- **“ביטול” is kept for cancellations only:**
  - The button that closes the route editor is “חזרה”.
  - The buttons that close the add-passenger form and the link panel are “סגירה”.
  - The button that backs out of the replace-guest question (D5), and of the route editor's “להחליף את התחנות ששינית?”, is “חזרה”.

### Keyboard and screen readers

The site aims at Israeli Standard 5568, level AA; the public accessibility statement (`/accessibility`) says what is in place. Every control works by keyboard alone, the same way wherever it appears:

- **Every page** starts with the link “דילוג לתוכן הראשי”, the first Tab stop, which moves focus to the page's main content. Focus is always visible.
- **Dropdown list** (e.g. the payments month, the ride type): ↓ or ↑ on the closed field opens it, with focus on the chosen option; ↓ ↑ move (going round at the ends), Home and End jump to the first and last; Enter or Space picks. Picking or Esc closes it and puts focus back on the field; Tab closes it and goes on to the next field.
- **Searchable list** (groups, places): typing filters it; ↓ ↑ move, Enter picks, Esc closes; focus stays in the box.
- **Date picker:** Enter, Space or ↓ opens the calendar, with focus on the chosen day (else the earliest day allowed, else today). ← is the next day and → the day before (the calendar reads right to left), ↓ ↑ a week, Home and End the ends of the week, PageDown and PageUp a month; days before the earliest allowed are skipped. Enter picks the day and closes it; Esc closes it. Either way focus goes back to the field.
- **Time picker:** opens with focus on the hour; ↓ ↑ move within the hours or the minutes, ← → move between them, Home and End jump to the ends. Enter on an hour sets it and keeps the panel open; Enter on the minutes sets them and closes it. Esc closes it. Focus goes back to the field.
- **Checkbox or switch** (the consent at sign-in, “יש גם נסיעת חזור”, “להירשם גם לנסיעת ה…”, the checkbox in a pop-up): Space or Enter ticks it; Enter never sends the form it's in.
- **A choice of one** (pickup and drop-off stops, the route to link): one Tab stop, on the chosen option; the arrows move to the next or previous option and choose it, going round.
- **In the search filters**, Enter on a closed place, date or time field runs the search, so there Space or ↓ opens it.
- **Pop-ups** (confirmations, the contact form, the alert form, the admin's group and place forms): focus moves into the pop-up and stays inside it (Tab goes round); Esc closes it, and focus goes back to the button that opened it.
- **The two windows that only their buttons close**, the new user's details (A1) and “עדיין כאן?” (A8): focus starts inside (on “שם מלא” / “כן, להישאר מחוברת”) and Tab goes round inside them.
- **The user menu** opens and closes with Enter; Esc closes it and puts focus back on its button.
- **Screen readers:** every field has a label and every button a name that includes its visible text; errors are written in words next to the field and read out; toasts and other notices are read out.

### Charges

Nothing is processed in the app. (The terms of use, §6, already set the rules for card payments through the site once they are added: a monthly charge per passenger for the rides she was booked on that departed, paid on in full to the driver. Until then, payment is between the driver and the passenger.) A booking counts as a charge in the passenger's payments only when all of these hold: the booking is still active, the driver didn't cancel that date, and the ride has departed. Each passenger marks her own rides as paid or unpaid; the driver never sees these marks.

### Ride lifecycle

Published → Open for booking → Full (optional) → Departed → History and payments

Open for booking → Cancelled for this date → Shown as cancelled · never charged

## 3. Screens and where things appear

*Every page except sign-in, the terms of use, the privacy policy, the accessibility statement and the site map requires a signed-in user with a completed profile. Signed-out visitors are sent to sign-in.*

| Screen | Address | Who | What it shows |
|---|---|---|---|
| Sign-in | `/login` | Anyone | Google sign-in, or a personal code for approved addresses (A6), consent to the terms of use and the privacy policy, site totals (members, and active routes (“מסלולים פעילים”) counted as on the admin page, migration 0049; refreshed hourly). Opens the onboarding window for new users. After an automatic sign-out it says she was signed out after 10 minutes without activity (A8). |
| Terms of use | `/terms` | Anyone | The terms text, including the cancellation policy, the driver's commitment that every ride she publishes meets regulation 84ב of the Traffic Regulations (shared rides), linked to its text on Nevo and quoted word for word in an appendix, and the rules for card payments through the site once they are added (§6 of the terms: not in the site yet). The site itself doesn't enforce the regulation's limits (four passengers, two rides a day, the price cap); the route editor allows up to 8 seats. |
| Privacy policy | `/privacy` | Anyone | The policy text, including the mailing and messages section. |
| Accessibility statement | `/accessibility` | Anyone | The accessibility statement required by the Service Accessibility Regulations (2013): the level the site aims at, what is in place (see “Keyboard and screen readers” in §2), known limitations (maps, Google sign-in), and how to report a problem (the support email and the “צרי קשר” form). Linked from the footer of every page. |
| Site map | `/site-map` | Anyone | Every page as links, in sections: “מידע כללי” (sign-in, the accessibility statement, the privacy policy, the terms of use, the cancellation policy), “אזור נוסעת”, “אזור נהגת” (with “הוספת מסלול”) and “האזור האישי” (alerts, profile). The signed-in sections follow the menus, and a note says they open after signing in. Pages for one ride or route, and the admin pages, aren't listed. Linked from the footer of every page. |
| Ride search | `/` | All | Greeting, the smart search box “חדש! חיפוש חכם ומהיר” with its arrow (C8) and, when it's focused, her recent searches under it (C9), filter bar (“מאיפה” and “לאן” with a swap button, date; departure from/until, ride type and the driver's name behind the filters icon; “ניקוי”; “חיפוש”), result cards for the next 7 days. Each recurring route appears as one card with a chip per date showing free seats. With no results, “עדכנו אותי כשתהיה נסיעה”; on a full card, “עדכנו אותי” (C10). |
| Ride details and booking | `/ride/[id]?date=` | All | Day picker (recurring), pickup and drop-off choice, price total, booking button, route map, driver card (contact details only after booking), vehicle, note. |
| My rides | `/my-rides` | Passenger | Tabs “נסיעות קרובות” (upcoming) and “היסטוריה” (past, newest first). Each row: time and date; the route, the origin on one line and “← destination” under it, then the “הלוך”/“חזור” tag of a return trip and the price; stops; driver contact; “ביטול ההרשמה”; and “הנהגת ביטלה את הנסיעה” when the driver cancelled. The rows share the same columns, so they line up as a table. From a 1000px-wide list the cancel button has a column of its own at the far end, left empty in rows without one; narrower, it sits under the driver's details. |
| My alerts | `/alerts?alert=` | Passenger | Her ride alerts with “N מתוך 3”, each with its places, dates, times, last valid day, “עריכה” and “ביטול ההתראה”; the one named in `?alert=` highlighted (C11). In the passenger menu only. |
| Payments | `/payments` | Passenger | Month picker (this month and the 3 before), totals for the month (total, paid, left to pay), one row per charged ride (its route as in my rides: origin, then “← destination”) with a paid/unpaid toggle, and an all-time unpaid balance per driver. |
| Weekly dashboard | `/dashboard?date=` | Driver | Week (Sunday–Saturday) containing the chosen date. Totals for the week; one folding section per day that has rides; one card per ride with its passengers and contact details, the day's stops, a map, cancel-for-date and add-passenger controls. |
| My routes | `/routes` | Driver | Tabs “מסלולים פעילים” (active), “היסטוריה” (one-time rides that departed) and “מסלולים מבוטלים” (one-time rides cancelled for their date). Every card has “שכפול נסיעה” (F2, F3). An active card's actions are grouped by topic: “עריכת מסלול” and “שכפול נסיעה”; a “הלוך וחזור” box — “נסיעת חזור ב־17:30” and “ביטול הקישור” on a leg of a pair, otherwise “הוספת נסיעה בכיוון ההפוך” and “קישור לנסיעה קיימת” (B7, B8); and “הסרת המסלול” last, on its own (F1). In the other tabs “נסיעת חזור ב־17:30” is among the card's details. |
| New route | `/routes/new` | Driver | Route editor, in numbered sections: 1 “מסלול” (group with a search box, type), 2 “מתי” (days or date, time), 3 “מקומות ומחיר” (seats, price, note), 4 “תחנות איסוף והורדה”, and on a new route 5 “נסיעת חזור”; beside it the map, with a one-line hint. “שמירה” comes first, then “חזרה”; on a phone they stay at the bottom of the screen. With `?copy=[id]`, “שכפול נסיעה”: the same editor filled from another of her routes (F2). Reached from “הוספת מסלול” on the dashboard. |
| Edit route | `/routes/[id]` | Driver | Same editor. Fully editable while nobody has booked the route; once booked, everything is locked except the note and adding new stops. |
| Profile | `/profile` | All | Name, phone, email (read-only, from her sign-in), optional vehicle (model, colour, seats), the emails about her rides (A7) and the daily passenger email (D7). Admins also see group management here. |
| Group management | `/admin/groups` | Admin | Site-wide totals (H5). Groups with how many active routes each has; add, change places, hide/show, delete. The list of places (H6). Personal-code addresses (H4). The group, place and address lists fold away under their titles; “קבוצה חדשה” and “מקום חדש” sit at the end of their list's title row and work while it's folded. |
| Not found | any unknown address | Anyone | “הדף לא נמצא”, with a link home. |

## 4. Scenarios

*Each scenario states what starts it, then what happens for the driver, for the passenger, and where the result appears. Rules and edge cases follow each one.*

### A. Accounts and access

#### A1. A new user signs in for the first time

**Trigger:** She ticks the consent to the terms of use and the privacy policy, and signs in with Google.

**Driver side**

Same flow; there is no separate driver sign-up.

**Passenger side**

- Google returns her to the app and a profile is created automatically, with her Google name and email.
- The onboarding window asks for her full name (editable) and phone (required). Vehicle details are optional.
- After saving she lands on ride search (admins on group management).

**Where it shows**

Onboarding window on `/login`. Afterwards the name and phone are on “הפרופיל שלי”.

**Rules:** until a phone is saved, every signed-in page sends her back to onboarding. Phone format is Israeli (e.g. 050-000-0000). Names are 2–60 characters; a Google name longer than 60 is cut to 60. If Google sign-in fails, the reason is shown on the sign-in page.

#### A2. A signed-out visitor opens any app page

**Trigger:** For example a shared link to a ride, or an expired session.

**Driver side**

Nothing; no data is read.

**Passenger side**

She is sent to sign-in. After signing in she lands on her home screen, not the link she opened.

**Where it shows**

`/login`. Only sign-in, the terms of use, the privacy policy and the not-found page are open to visitors.

#### A3. A user edits her profile

**Trigger:** She changes her name, phone or vehicle on “הפרופיל שלי”.

**Driver side**

- If she is a driver, her new name appears on her ride cards and ride pages right away.
- Her new phone is what booked passengers see.
- Her vehicle model and colour show on her ride pages.

**Passenger side**

Her drivers see her new name and phone on their dashboards.

**Where it shows**

Profile, ride cards, ride page driver card, driver dashboard passenger rows.

**Rules:** the email can't be edited; it always comes from her sign-in. Vehicle details are all-or-nothing: once she adds a car, model, colour and 1–8 seats are required. Having a vehicle is not required to publish routes.

#### A4. A user switches between passenger and driver mode

**Trigger:** She uses the mode toggle in the top bar, or opens a page of the other mode.

**Driver side**

Driver menu: weekly dashboard and my routes.

**Passenger side**

Passenger menu: search, my rides, payments.

**Where it shows**

Sidebar on desktop, bottom tab bar on phones. Profile and group pages keep the last mode, remembered in this browser only.

#### A5. A user signs out

**Trigger:** She opens the user menu (her name and initials in the top bar; it opens centred under them) and chooses “התנתקות”, beside an open-door icon.

**Driver side**

Her routes and bookings are untouched.

**Passenger side**

Her session cookies are removed, even if Google already ended the session, and she returns to sign-in.

**Where it shows**

`/login`.

#### A6. A user without Google signs in with a personal code

**Trigger:** An admin added her address and gave her the code (H4). She opens “אין לך חשבון Google? כניסה עם קוד אישי”, ticks the consent and enters her email and code.

**Passenger side**

- She is signed in. The first time, the onboarding window asks for her name and phone, as in A1.
- The same code works every time.
- If she's new or forgot it, “משתמשת חדשה או שכחת את הקוד? שלחי לנו מייל” copies the support address and shows it. The contact form needs a signed-in user, so it can't help here.

**Where it shows**

`/login`, under the Google button.

**Rules:** the code is 8 digits and permanent, like a password. Any wrong address or code shows “המייל או הקוד שגויים.”, so the page doesn't show who is approved. An address gets 10 attempts an hour. An approved address that also has Google can use either way in, and both reach the same account.

#### A7. A member gets emails about her rides

**Trigger:** Something happens to a ride she booked or drives. The setting is under “מיילים על הנסיעות שלי” on “הפרופיל שלי”: a button that shows its state (“פעיל” or “כבוי”) switches it, and “שמירת הגדרות ההתראות” saves it, with “ההגדרות נשמרו”.

**Driver side**

- When a passenger cancels a booking on her ride: “נוסעת ביטלה הרשמה: …”, with the passenger's name, her boarding stop and a link to that day on the dashboard (E1). Not when her update email (D7) will show the cancellation instead: the update is on, her daily email for that date went out, and the passenger booked before it.
- Nothing when she cancels a date or adds or removes a guest herself: she knows.

**Passenger side**

- When she books: “נרשמת לנסיעה: …”, with the ride, her stops, the price and the driver's name and phone (C3, C4).
- When she cancels: “ההרשמה בוטלה: …”, without the driver's phone (E1).
- When the driver cancels a date she booked, or removes the route: “הנהגת ביטלה את הנסיעה: …”, with the driver's name and phone and that she won't be charged (D2, F1).
- When a newly published route matches one of her ride alerts: “נמצאה נסיעה מתאימה: …”; when a seat opens on a full ride that matches one: “התפנה מקום בנסיעה: …” (C10).

**Where it shows**

Her mailbox, at her sign-in address. Each email links to “הנסיעות שלי” (or the dashboard) and to the profile, to change the settings.

**Rules:** the emails are on until she turns them off. They go out on the same 5-minute run as D7, so they arrive within about 5 minutes, and what happened between two runs comes in one email per kind: several dates booked at once are one email. An email is left out when its news is already stale at the run: a booking cancelled since, or whose date the driver cancelled since, gets no booking email (the cancellation email still goes); a ride that already left gets none. Turning the emails off also stops those already waiting. Passengers the driver added have no account, so nothing is sent to them or about them. A failed send is tried again every 5 minutes until the ride leaves. There is no reminder before a ride.

#### A8. A signed-in user is inactive for 10 minutes

**Trigger:** No click, tap, key, scroll or mouse movement on any of her open tabs of the site for 10 minutes. Admins too.

**Driver side**

Her routes and bookings are untouched.

**Passenger side**

- After 9 minutes a window asks “עדיין כאן?” and counts down the last minute. “כן, להישאר מחוברת” keeps her signed in; “להתנתק עכשיו” signs her out at once. While the window is open, only its buttons count as activity.
- At 10 minutes she is signed out as in A5 and lands on sign-in with “התנתקת אוטומטית אחרי 10 דקות ללא פעילות. אפשר להתחבר שוב.”

**Where it shows**

Every signed-in page; then `/login`.

**Rules:** activity in one tab keeps all her tabs signed in. Time counts while the tab is in the background or the device sleeps: on waking she is signed out if the 10 minutes have passed. The server checks too, for a closed tab: a request more than 11 minutes after her last one signs her out the same way (the extra minute allows for the page reporting activity at most once a minute). Unsaved form input is lost.

### B. Publishing routes

#### B1. A driver publishes a recurring route

**Trigger:** On “מסלול חדש” she picks a group, “מסלול קבוע”, weekdays, a start date, time, seats, price, an optional note, and adds stops.

**Driver side**

- She is taken to my routes with “המסלול נשמר ופורסם”.
- The route appears under “מסלולים פעילים”, newest first.
- Each of its dates appears on the weekly dashboard.
- The ⓘ beside “מסלול נסיעה” reads “לא מצאת את המסלול? צרי קשר להוספתו.”.

**Passenger side**

- From the start date, each weekday appears in search within the 7-day window.
- One card per route, with a chip per date showing free seats.

**Where it shows**

Driver: `/routes`, `/dashboard`. Passenger: `/`, `/ride/[id]`. Also counted in the sign-in page's active-routes total.

**Rules:** at least one weekday (Sunday–Friday); the start date can't be in the past; at least one pickup and one drop-off stop; 1–8 seats. The same driver also sees her route in search, marked as hers (B6).

#### B2. A driver publishes a one-time ride

**Trigger:** Same editor, with “נסיעה חד־פעמית” and a single date.

**Driver side**

Listed under “מסלולים פעילים” until it departs, then under “היסטוריה”. Shown on the dashboard on its date.

**Passenger side**

Appears in search once its date is within the next 7 days (or when she searches that date), until departure.

**Where it shows**

`/routes`, `/dashboard`, `/`, `/ride/[id]`.

**Rules:** the date can't be in the past; it may fall on Saturday.

#### B3. A driver marks stops on the map, or skips the map

**Trigger:** For each stop she can name it only, or also place a pin.

**Driver side**

Pins can only be placed inside the group's map area. Unplaced stops are still valid. The hint under the map's title reads “לחצי על 📍 ליד תחנה ואז על המפה”, and once a pin she can move is on the map, “גררי תחנה לשינוי המיקום”.

**Passenger side**

The ride page lists all stops by name. The map shows only stops with pins, and only when at least one exists; the chosen pickup and drop-off are highlighted.

**Where it shows**

Ride page map; driver's dashboard map on each ride card.

#### B4. A driver wants to change a published route

**Trigger:** She opens “עריכת מסלול” on an active route.

**Driver side**

- **Nobody has booked the route** (no booking on any date, past or future, cancelled ones included): one plain line above the form reads “עדיין לא נרשמו נוסעות — אפשר לשנות הכול.”. Every field is editable — group, type, days, date, time, seats, price, note — and saved stops can be renamed, moved on the map or removed, like in a new route. If its group was hidden since, the first visible group is selected instead. Saving updates the same route.
- **A passenger has booked it:** a warning with a lock reads “כבר נרשמו נוסעות — אפשר לערוך את ההערה, להוסיף תחנות ולשנות תחנות שאף אחת לא נרשמה אליהן…”, and everything is locked except the note and the stops nobody chose. Locked fields, and the stops a booking uses, are shown faded with a not-allowed cursor; those stops have no map or remove buttons.
  - She can change the note (up to 200 characters) or clear it.
  - Saving new stops adds them after the existing ones.
  - To change days, time, seats or price, the warning tells her to duplicate the ride (“שכפלי את הנסיעה, שני את מה שצריך והסירי את המסלול הזה”) — duplicating first, because a removed route can't be copied.
- If a passenger books while she has the full editor open, saving is refused with `ROUTE_LOCKED`.
- **A leg of a return trip** (B7) is edited on its own, by the rules above for that leg alone. Its editor has the “הלוך | חזור” switch under the title, the outbound first — this leg marked, the other a link to its editor — and under it “שתי הנסיעות מקושרות, וכל אחת נשמרת בנפרד. שמרי את השינויים לפני המעבר לנסיעת החזור.”; the map shows only this leg. Changing this leg's days, date or time doesn't change the other leg.

**Passenger side**

A route nobody has booked has no one to affect. Booked passengers keep exactly what they booked. New stops become available for new bookings. The updated note shows on the ride page for everyone, including passengers who already booked.

**Where it shows**

`/routes/[id]`; new stops and the note on the ride page; new stops on the dashboard.

**Rules:** enforced in the database too (`ROUTE_LOCKED`: “כבר נרשמו נוסעות למסלול, ולכן אי אפשר לשנות אותו — אפשר רק לערוך את ההערה ולהוסיף תחנות.”). Passengers aren't notified when the note changes. Not available for a one-time ride that has departed or was cancelled; opening its address returns to my routes.

#### B5. A driver's form has a problem

**Trigger:** She saves with a missing day, date, stop, or an invalid price or seat count.

**Driver side**

The field shows the problem (e.g. “יש לבחור לפחות יום אחד”, “יש להוסיף לפחות תחנת איסוף אחת”, “בין 1 ל־8 מקומות”, “מחיר לא תקין”). A stop without a name shows “יש לתת שם לכל תחנה”; a one-letter name shows “שם התחנה צריך להכיל לפחות 2 תווים”. Nothing is saved.

**Passenger side**

Nothing changes.

**Where it shows**

Inline in the route editor.

#### B6. A driver looks at her own ride as passengers see it

**Trigger:** She searches in passenger mode and finds her own route.

**Driver side**

- Her card says “הנסיעה שלך” and its button is “צפייה בנסיעה”.
- The ride page shows everything but can't be booked: “זו הנסיעה שלך · כך רואות אותה הנוסעות”, with a link to my routes.

**Passenger side**

Not applicable.

**Where it shows**

`/` and `/ride/[id]`.

**Rules:** the database also refuses it (`OWN_RIDE`).

#### B7. A driver publishes a ride with its return, or adds the other direction

**Trigger:** In the route editor she turns on “יש גם נסיעת חזור”; or on a standalone route's card she chooses “הוספת נסיעה בכיוון ההפוך”.

**Driver side**

- Section 5 opens with the reverse group selected, the outbound's seats, price and note, and its stops reversed (drop-offs become pickups, last first). The days line repeats the outbound's days or date. The return time starts empty. The return is laid out like the outbound: section 5 holds the switch and its route, then “מתי”, “מקומות ומחיר” and “תחנות איסוף והורדה” for it (sections 6–8, each title ending “— נסיעת חזור”), with seats, price and note open.
- When no group goes the other way — none between the same places reversed, or several between the same cities and none closer than the others — the return's group stays empty and reads “אין מסלול בכיוון ההפוך. יש לפנות למנהלת המערכת.”; she can still pick any other group.
- The map gets a “הלוך | חזור” switch; pressing a return stop's pin switches it to “חזור”. “העתקת התחנות מההלוך בסדר הפוך”, above the return's stops, refills them, asking first if she changed them.
- “שמירה” publishes both or nothing; an error about the return starts with “בנסיעת החזור:”. Success: my routes with “הנסיעה ונסיעת החזור נשמרו ופורסמו”.
- The other direction of an existing route shows that route read-only; the new one may leave earlier or later, and the earlier becomes “הלוך”. Success: “הנסיעה בכיוון ההפוך נשמרה ופורסמה”.
- Each leg's card shows “הלוך” / “חזור”, and the two cards share a row of their own, the outbound first (on a phone, one under the other) — whatever their places. Copying a leg copies both.

**Passenger side**

Each leg is found and booked as any route; see C12.

**Where it shows**

`/routes/new`, `/routes/new?opposite=<id>`, `/routes`.

**Rules:** the return needs another group and a later time (“שעת החזור צריכה להיות אחרי שעת היציאה”); the other direction only another time. Not offered for a route that already has a partner, or a one-time ride that left or was cancelled. Errors: `RETURN_SAME_GROUP`, `RETURN_TIME_ORDER`, `ALREADY_PAIRED`, `RETURN_*`.

#### B8. A driver links two of her routes, or unlinks them

**Trigger:** “קישור לנסיעה קיימת” on a standalone card, or “ביטול הקישור” on a paired one.

**Driver side**

- Linking lists her routes that can be linked — another group, the same kind, a day in common (or the same date), another time — to pick one and confirm: “הנסיעות קושרו”. With none: “אין לך נסיעה מתאימה לקישור — אפשר להוסיף נסיעה בכיוון ההפוך.”
- Unlinking asks “לבטל את הקישור בין ההלוך לחזור? שתי הנסיעות יישארו מפורסמות, כל אחת בנפרד.” — “הקישור בוטל”.
- Removing a paired route (F1) offers “להסיר גם את נסיעת החזור” (or ההלוך), unchecked; cancelling a date (D2) offers “לבטל גם את נסיעת החזור באותו יום”, unchecked, when the partner runs that day.

**Passenger side**

Existing bookings don't change. Removing or cancelling the partner too follows F1 / D2 for its passengers.

**Where it shows**

`/routes`, `/dashboard`.

**Rules:** `CANNOT_LINK`, `ALREADY_PAIRED`. Routes already published were linked once by the migration when the match was unique (an exact reverse group, the same days or date, different times).

### C. Finding and booking a ride

#### C1. A passenger searches

**Trigger:** She opens “מציאת נסיעה”, optionally filters, and presses “חיפוש” (or Enter in a filter), or writes a sentence in smart search and presses its arrow or Enter (C8).

**Driver side**

Nothing. Her searches are kept for her alone (C9).

**Passenger side**

- The results load only when she runs the search. Changing a filter, swapping places or picking a recent search (C9) only fills the filters; “ניקוי” (always shown, beside the filters icon) puts the search back as it first opens: no filters, the filters icon closed, every ride shown. While a search's results load, the current ones stay, dimmed, and the icon on “חיפוש” turns.
- Enter in a filter runs the search when its list is closed. In an open list, Enter only picks (and closes the list); the next Enter runs the search. Focus alone doesn't open a list: a click, typing, ↓ or Space does. On a button (“ניקוי”, “החלפת כיוון”, the filters icon), Enter presses that button; in smart search, Enter runs smart search only (C8).
- Without a date: rides from today through the next 6 days. With a date: that day only.
- Filters: “מאיפה” (from) and “לאן” (to), each one or more cities or places — a whole city (“בית שמש (כל העיר)”) covers every place in it; rides are found only in the direction picked, and “החלפת כיוון” swaps the two for the ride back. The list shows each city's whole-city option with its places indented under it by neighborhood only (“רמה ג”); while she types, matches show in full (“בית שמש, רמה ג”), since their city may be filtered out. Also ride type, departure from and until (inclusive), and “שם הנהגת” (the driver's name: part of it is enough, any case and spacing; placeholder “כל הנהגות”), behind the filters icon (named “עוד סינונים” for screen readers), which shows how many of them are set. The driver's name is kept in the address (`?driver=`) but not as part of a recent search (C9) or an alert (C10). An older link with `?group=` still narrows to those groups.
- Each route is one card, its dates in order. Full cards (no date with a free seat) come first, then partly booked ones, then empty ones (no date with a passenger yet); within each, by the driver's name in Hebrew order, and one driver's cards by their first date, then time. The two legs of a return trip stay side by side, the outbound always first, and are placed as one: full only when both legs are, empty only when neither has a passenger, partly booked otherwise. The heading shows how many were found (“N תוצאות”), with or without filters.
- No results, including picks with no group between them: “לא נמצאו נסיעות מתאימות”, with “נסי לשנות את המקומות, התאריך או השעה.”

**Where it shows**

`/`; the filters are kept in the address, so the search can be shared or reloaded (opening such a link isn't kept as a recent search). On a phone, “חיפוש” scrolls down to the results. “חזרה לכל הנסיעות” on a ride page returns to the last search in that browser tab, with its filters.

**Rules:** search never lists rides that departed, dates the driver cancelled, removed routes, or routes in hidden groups (which also can't be booked by link, H2). A past date in the address is ignored. "From" later than "until" is swapped. Full dates still appear, with a “מלאה” chip.

#### C2. A passenger opens a ride before booking

**Trigger:** She clicks “לפרטים והרשמה” or a date chip.

**Driver side**

Nothing.

**Passenger side**

- She sees the driver's name, vehicle, route, date, time, free seats, note, stops and map.
- The driver's phone and email are hidden: “פרטי הקשר יוצגו אחרי ההרשמה.”
- The first pickup and drop-off are pre-selected; the price total updates with the number of dates.

**Where it shows**

`/ride/[id]?date=`.

#### C3. A passenger books one date

**Trigger:** She chooses stops and presses “אישור הרשמה לנסיעה”.

**Driver side**

- The passenger appears on that day's ride card with her name, phone, email and stops.
- The ride's free seats go down; the week's booked count goes up.
- No email is sent to her as it happens; her daily email's update (D7) can list it.

**Passenger side**

- She is taken to my rides with “הנסיעה נוספה לנסיעות שלי”.
- The driver's phone and email now show on the ride page and in my rides.
- The ride page now says “את רשומה לנסיעה”.
- Within about 5 minutes she gets an email, “נרשמת לנסיעה: …”, with the ride, her stops, the price and the driver's name and phone (A7).

**Where it shows**

Passenger: `/my-rides` upcoming tab. Driver: `/dashboard` ride card, stops box (“התחנות של היום”) and map.

**Rules:** the database checks, in order: the route runs that day and is active; it's not her own ride; the date isn't cancelled and hasn't departed; both stops belong to the route and are active; she isn't already booked; a seat is free.

#### C4. A passenger books several dates of a recurring route

**Trigger:** Under “בחרי ימים” she marks several dates and presses “אישור הרשמה ל־N ימים”.

**Driver side**

She appears on each booked date's ride card.

**Passenger side**

- All succeed: same as C3. One email lists every date she booked: “נרשמת ל־N נסיעות” (A7).
- Some fail: she stays on the page with “נרשמת ל־X מתוך N הימים. לא נרשמת ל: …”, listing each failed date and why. The successful dates are booked.
- All fail: the reasons are listed and nothing is booked.

**Where it shows**

Ride page message; my rides for the booked dates.

**Rules:** the same stops apply to every chosen date; up to 6 dates per request (the ride days in the 7-day window, Sunday–Friday). Dates she's already booked show “רשומה” and can't be chosen; full dates show “מלאה”.

#### C5. Two passengers try to take the last seat at the same moment

**Trigger:** Both press book on a ride with one free seat.

**Driver side**

Exactly one passenger appears; the ride shows as full.

**Passenger side**

The first is booked. The second sees “הנסיעה התמלאה — אין יותר מקומות פנויים.”

**Where it shows**

Ride page error for the second passenger.

**Rules:** bookings on a route are handled one at a time, so the seat limit can't be exceeded.

#### C6. A passenger can't book: full, already booked, unavailable

**Trigger:** She opens a ride that is full, that she already booked, or that was cancelled, removed or departed.

**Driver side**

Nothing changes.

**Passenger side**

- Full: “הנסיעה מלאה” on the button; the search card shows “אין מקום” when every date is full.
- Already booked: “את רשומה לנסיעה” with a link to my rides.
- Cancelled, removed or departed: “הנסיעה אינה זמינה”.
- If it changed while the page was open, pressing book shows “הנסיעה אינה זמינה יותר (בוטלה או שכבר יצאה).”

**Where it shows**

Ride page button and message.

#### C7. A passenger opens a ride address that doesn't exist

**Trigger:** A mistyped or invalid route id or date in the address.

**Driver side**

Nothing.

**Passenger side**

The not-found page: “הדף לא נמצא”.

**Where it shows**

Not-found page.

#### C8. A passenger searches by writing a sentence (smart search)

**Trigger:** On “מציאת נסיעה” she types in the box “חדש! חיפוש חכם ומהיר”, for example “בית שמש לירושלים מחר בבוקר, קבועה” (the box's own example).

**Driver side**

Nothing.

**Passenger side**

- As she types, after a short pause, the filters fill in from the sentence: “מאיפה”, “לאן”, the date, departure from and until, and ride type (the filters icon opens for the last three). A filter it fills or changes flashes, and stays green until she changes it herself. A filter the sentence no longer names is emptied, so deleting a word takes it out.
- The arrow at the end of the box (pale until there's a sentence), or Enter, runs the search, as “חיפוש” would with those filters (C1), and keeps those filters as a recent search (C9) — never the sentence. Until then the results don't change. The ✕ in the box clears the sentence and every filter; the results stay until she searches again.
- **Places:** names from the place list. A city (“בית שמש”) is the whole city; “בית שמש רמה ג” or the neighborhood alone (“רמה ג”) is that place. Quotes, ׳ and dashes don't matter (“רמה ג׳”). Hebrew's joined letters are read too: “מבית שמש”, “לירושלים”, “ומרמה ג”. “מ” in front, or “מ” / “מכיוון” before it, means from; “ל”, “ל” / “לכיוון” means to. Places without either fill the ends in order: “בית שמש ירושלים” goes from the first to the second, and a single place is where from.
- **A neighborhood in several cities:** all of them are searched, and under the box “התכוונת ל…?” offers them (up to 6; any more are in the filter itself). A pick puts that place only in the filter (the arrow searches it); it stays picked, without asking again, while the sentence still names that neighborhood.
- **Date:** “היום”, “מחר”, “מחרתיים”, “יום ראשון”–“יום שישי” or “יום א׳”–“יום ו׳”, and “שבת” — a weekday is the next one to come (today's weekday means next week). No day: the next 7 days.
- **Time:** “בבוקר” 06:00–11:00, “בצהריים” 11:00–14:00, “אחר הצהריים” / “אחה״צ” 14:00–17:00, “בערב” 17:00–21:00, “בלילה” 20:00–23:59. An hour (“בשמונה”, “8:00”, “ב-8”, “בשעה 8”) is half an hour each way of it. “אחרי 4” / “מ-4”, “עד 9” / “לפני 9” and “בין 8 ל-10” set one end or both, and narrow a part of the day (“בבוקר עד 9” is 06:00–09:00). Hours 1–5 are afternoon unless she says “בבוקר”; with “בערב”, “בלילה” or “אחר הצהריים” an hour is after noon.
- **Ride type:** “קבועה”, “קבוע”, “כל יום”, “כל שבוע” are fixed rides; “חד פעמית”, “חד־פעמית”, “פעם אחת” are one-time rides.

**Where it shows**

`/`, at the top of the search card, above the filters. The results and the address are those of the filters (C1); the sentence itself isn't kept in the address.

**Rules:** fixed rules over the site's own place list, run in her browser: no AI, and the sentence itself is never sent or saved (only the filters of a search she runs, C9). Words it doesn't know are skipped without an error; fewer than 2 characters, or nothing it knows, changes nothing. Other dates (“15 לחודש”, “בעוד שבועיים”), price and seats aren't understood — the filters cover those. The search card's background slowly shifts between soft tints, and stands still for users who turn animations off.

#### C9. A passenger reuses a recent search

**Trigger:** She runs a search (“חיפוש”, or smart search's arrow or Enter), and later clicks into the smart search box.

**Driver side**

Nothing.

**Passenger side**

- Each search she runs is kept: its filters — the places at each end, the date, departure from and until, the ride type — never the sentence she typed. Opening a search's link, reloading, changing filters or picking a recent search keeps nothing. A search with no filter isn't kept.
- Every time the smart search box gets focus (empty or not) a list opens under it, “חיפושים אחרונים”: her latest 3, the search on screen included, so one she just ran shows at once. Each shows every place picked, each city in bold with its neighborhoods in brackets (“**ירושלים** (גבעת שאול, רמות) ← **בית שמש**”; nothing picked reads “מכל מקום” / “לכל מקום”), and under it the full date, the departure times and the ride type, each with an icon — only those she set.
- A pick fills the filters with it (they flash, as smart search's do) and closes the list; “חיפוש” then runs it. Typing, running a search, Esc or leaving the box closes the list; ↓ / ↑ open it and move, Enter picks. A ✕ beside each search, set apart from it in a tap-sized square, deletes that search only, at once and with no pop-up (named “מחיקת החיפוש: …” for screen readers); pressing it never picks the search, and focus stays in the box with the list open. By keyboard, Delete on the marked search does the same. The list closes when the last one goes.

**Where it shows**

`/`, a dropdown under the smart search box, over the filters.

**Rules:** the database keeps them (`search_history`, migration 0050), saved only through `record_search`: the same filters, picked in any order, move up instead of repeating; a search for a past date isn't kept, and one whose date passes is removed; she keeps her 4 latest. She reads and deletes only her own; they're deleted with her account. One whose places are no longer offered (a hidden group) isn't listed.

#### C10. A passenger asks to hear when a matching ride is published, or a seat opens

**Trigger:** One of two entry points, which open the same form and save the same kind of alert:
- Her search finds no rides, and she presses “עדכנו אותי” under the results.
- A ride card in the results is full (every date on it full), and she presses its “עדכנו אותי” (named “עדכנו אותי כשיתפנה מקום”, shown on hover; the same size as the other cards' buttons). Her own rides never offer it.

**Driver side**

Nothing when the alert is saved. When she later publishes a new route that matches it, or a passenger cancels on a full ride that matches it, the passenger with the alert is emailed (below); the driver isn't told.

**Passenger side**

- No results: the button is inside the “לא נמצאו נסיעות מתאימות” card, under “נסי לשנות את הסינון, או הגדירי התראה לנסיעה מתאימה.”. Results that are all full show no banner: each full card has its own button, in place of the booking button. A card with a free date has none.
- It opens “התראה על נסיעה” (“מייל כשתפורסם נסיעה מתאימה או יתפנה בה מקום. תוקף: עד תאריך הסיום, או 7 ימים.”): “מאיפה” and “לאן” (required, one or more cities or places, as in search), “מתאריך” and “עד תאריך”, “יציאה משעה” and “עד שעה”. From no results, filled from the search: its places, its date in both date fields (or empty), its times. From a card, filled from the card: its two places, its first date as “מתאריך” and its last as “עד תאריך”, no times. She can change any of them before “שמירה”; the button between “מאיפה” and “לאן” (“החלפת כיוון”, two arrows, as in the search) swaps them; “כל שעה” empties both times. A time range may cross midnight (“22:00–02:00”), so it isn't swapped as the search's is.
- Saved: the button gives way to a light-green confirmation with a check mark and “ההתראה נשמרה, להתראות שלי ←”, where “להתראות שלי” links to her alerts (C11). Under no results, a second line adds “נשלח לך מייל כשתפורסם נסיעה מתאימה או יתפנה בה מקום.”. On a card, it's compact: the check and the link only (“ההתראה נשמרה” is still read out to screen readers).
- Refused with “הגעת למגבלה של 3 התראות פעילות — בטלי התראה קיימת כדי להוסיף חדשה.” when she has 3; with “כבר יש לך התראה עם אותם מקומות, תאריכים ושעות.” for an exact duplicate.
- When a newly published route matches, she gets “נמצאה נסיעה מתאימה: [מוצא] ← [יעד]” within about 5 minutes (A7): the matching dates (the first 7, “ועוד N” after), the departure time, the price and the driver's name; “כדאי לבדוק שעדיין יש מקום פנוי — ייתכן שהנסיעה התמלאה בינתיים.”; a link to the ride; each alert that fired, with “הסרת ההתראה” (to C11 with that alert highlighted); and a link to “ההתראות שלי”.
- When a seat opens on a full ride that matches, she gets “התפנה מקום בנסיעה: [מוצא] ← [יעד]” within about 5 minutes (A7): that date, the departure time, the price and the driver's name; “המקום פנוי למי שנרשמת ראשונה — כדאי למהר.”; a link to the ride on that date; and the same alert links.

**Where it shows**

`/`, under the results and on full ride cards; the email in her mailbox.

**Rules:** the database keeps alerts (`ride_alerts`, migration 0051), saved only through `create_ride_alert`. Every alert has both triggers, whichever entry point saved it (migration 0052).
- **Expiry:** with a start and an end date, at the end of the end date; a start date only, at the end of the 7th day after it; an end date only, at the end of the end date (matching starts at once); no dates, 7 days after saving. An expired alert is deleted on the next 5-minute run, with no history; until then it isn't listed or counted.
- **Limit and duplicates:** at most 3 at a time. Two alerts are the same only when the places, the date range and the time range all match exactly; one without dates and one with dates for the same places may coexist.
- **Matching a new route:** only a newly published route triggers this — editing a route, at any stage, never does, and neither does a route published before the alert. A route matches when its group's places are among the alert's picks at each end (a whole city covers its places, exactly as search finds rides), at least one date it runs is in the future and within the alert's range (and before the alert expires), its departure time is in the time range (inclusive), the alert hasn't expired, it has a free seat on such a date, and she isn't its driver. Routes in hidden groups match nothing.
- **Matching a seat that opens:** a booking on a ride stops being active — the passenger cancels, or the driver removes a passenger she added — and the ride, full before, has a free seat after. Checked when the change is saved as a whole, so a booking replaced in the same step (a guest's booking taken over by her account) opens nothing. The ride matches as a new route would, for that one date: same places, the date in the alert's range, still ahead and not cancelled, the departure time (that date's, if the driver changed it) in the time range. Not told: the driver, a passenger already booked on that date, and the passenger who just cancelled. An alert hears about a given date of a route once; a seat opening on it again sends nothing more.
- **Email:** for a new route, one per passenger per route, listing every alert of hers it matched; for a seat, one per passenger, route and date. They follow “מיילים על הנסיעות שלי” (A7): off, nothing is sent, including what was waiting. For a new route, seats aren't checked again before sending; a route removed before the run isn't sent. For a seat, it's checked again: a seat taken again, a date cancelled or past, a route removed, or her booking on it since, sends nothing. A fired alert stays until it expires and fires again. A failed send is tried again on the next run.

#### C11. A passenger manages her alerts

**Trigger:** She opens “ההתראות שלי” from the menu, in either mode (“התראות” on a phone's bottom bar), or the email's “הסרת ההתראה” or “ההתראות שלי” link.

**Driver side**

Nothing.

**Passenger side**

- A page of its own, “התראות פעילות” with “נשלח לך מייל כשתפורסם נסיעה חדשה שמתאימה, או כשיתפנה מקום בנסיעה מלאה שמתאימה” and “N מתוך 3”. Each row: the places at each end (each city in bold with its neighborhoods in brackets, as in C9), the date range and “יציאה …” times she set (or “כל תאריך וכל שעה”), “בתוקף עד …” (the last day it's valid), “עריכה” and “ביטול ההתראה”.
- “עריכה” opens the alert form (C10) as “עריכת התראה”, filled from the alert (a start date already past opens as today). “שמירה” updates it, with “ההתראה עודכנה”. It's refused, as when saving, for a duplicate of another of her alerts; the limit of 3 doesn't apply.
- “ביטול ההתראה” asks in a pop-up, “לבטל את ההתראה?”, naming its places, dates and times, with “לא יישלחו לך עוד מיילים עליה.” “כן, לבטל” deletes it, with “ההתראה בוטלה”.
- From the email's “הסרת ההתראה” link, the page opens with that alert highlighted and scrolled into view, and focus on its “ביטול ההתראה”; nothing is cancelled until she presses it and confirms. The link needs her signed in, like every app page (A2).
- No alerts: “אין לך התראות פעילות”, “לא מצאת נסיעה? הגדירי התראה ונשלח לך מייל כשתפורסם אחת מתאימה.”, and “מציאת נסיעה”.

**Where it shows**

`/alerts` (`?alert=<id>` from the email), its own page in the passenger menu, between “הנסיעות שלי” and “מעקב תשלומים”. Not in the driver menu.

#### C12. A passenger books the outbound and the return together

**Trigger:** She opens a leg of a return trip whose other leg can be booked on one of the dates shown.

**Driver side**

Two bookings arrive, one on each leg, as if booked separately.

**Passenger side**

- In search, the leg's card adds “נסיעת חזור ב־17:30” (or “נסיעת הלוך ב־07:15”).
- On the ride page, every date chip of a leg says how the return stands that day, whether or not the date is chosen: “עם חזור” where it can be booked, else “החזור מלא”, “בלי חזור” or “רשומה לחזור”. Under the stops, “להירשם גם לנסיעת החזור” (off), with “חזור ב־17:30 · ₪12”, shows only while a chosen date has room on the return, not where it's full or doesn't run. Choosing dates brings it or takes it away at once, and when it goes it turns off. On, it shows the return's own pickup and drop-off, preselected to the stops named as hers the other way round. A date without the return stays selectable and books the outbound only.
- Before she submits: “הלוך וחזור ב־3 ימים · רק הלוך ביום אחד (ג 3.12 — החזור מלא)”; the total adds the return's price on its dates; the button reads “הרשמה להלוך וחזור” / “הרשמה ל־N ימים”.
- Each booking is made on its own: a full return never stops the outbound. All booked: my rides with “הנסיעות נוספו לנסיעות שלי”. Otherwise she stays on the page with “נרשמת ל־5 מתוך 6 נסיעות. לא נרשמת ל: …”, each by date and leg; the rest stay booked.
- Already booked on this leg while the other is open: “להרשמה גם לנסיעת החזור ←” opens it.
- My rides tags each leg “הלוך” / “חזור”. Cancelling one while she also holds the other that day adds a checkbox to the pop-up, “לבטל גם את ההרשמה לנסיעת ה<other leg> באותו יום”, unchecked. Checked, both are cancelled. If only the first is cancelled, my rides reloads with “ההרשמה לנסיעה אחת בוטלה, אבל ההרשמה לנסיעה השנייה לא בוטלה: …” and the reason; the other booking stays.
- Emails group as today; when every ride in one comes in same-day pairs, the subject says so: “נרשמת להלוך וחזור: …” / “נרשמת להלוך וחזור ל־3 ימים” (also for her cancellation and the driver's).

**Where it shows**

`/`, `/ride/[id]`, `/my-rides`, emails.

**Rules:** as C3/C4 for each leg (`book_ride` per leg and date). The partner's map isn't drawn; its stops are listed by name.

**Rules:** she reads, edits and cancels only her own; they're deleted with her account. Edits go only through `update_ride_alert` (migration 0053), with the checks of saving except the limit (both use the same checks, `check_ride_alert`). An edited alert expires as if saved at the edit (C10's expiry, from its new dates). Matches still waiting to be emailed are dropped, since they were for what it asked before; what was already sent stays sent, so a ride date she heard about isn't sent again. Routes published before the edit aren't matched against it.

### D. The driver's day

#### D1. A driver opens her weekly dashboard

**Trigger:** She opens “לוח נהגת שבועי”, optionally picking another week.

**Driver side**

- The week runs Sunday to Saturday. Only days with rides are listed.
- Totals: “נוסעות רשומות לשבוע הקרוב” (booked passengers) and rides this week (cancelled dates excluded).
- Today's rides start open; otherwise the chosen date or the first ride day.
- Today is marked “היום”. A day whose rides that weren't cancelled have all left shows “שעת היציאה עברה”: every earlier day of the week, and today once its last ride has left.
- No rides: “אין לך נסיעות בשבוע הזה”.

**Passenger side**

Not applicable.

**Where it shows**

`/dashboard`. Each ride card:

- A gray header: the departure time in large type, the route, and two chips — the ride type and the seats left, “נשארו N מקומות פנויים” (“נשאר מקום פנוי אחד”; “אין מקומות פנויים” in lime when full). The fold arrow is at the far end; on phones the cancel button goes on the line under the route.
- “נוסעות רשומות ופרטי קשר”: one row per passenger with her name and, under it, “איסוף: … · הורדה: …” (plus “נוספה על ידך” for a guest, D4). Her phone and email are shown as buttons, each with its icon and the number or address, that call or write to her (a guest has no email); on phones they go on the line under her name. “הוספת נוסעת” is the last row of the list, under the line “תיאמת בטלפון? הוסיפי כאן.” An empty list says instead “עדיין אין נוסעות. אפשר להוסיף ידנית למטה.” (just the first sentence when the button isn't offered).
- “התחנות של היום”: one line of the booked stops in route order, pickups then drop-offs, each with who gets on or off there, and the איסוף / הורדה legend. The map beside it has no legend of its own; it shows its own only when no one has booked yet.

**Rules:** removed routes don't appear. Cancelled dates still appear, marked “בוטלה לתאריך זה”.

#### D2. A driver cancels one date before it leaves

**Trigger:** She presses “ביטול הנסיעה לתאריך זה בלבד” and confirms in the pop-up “לבטל את הנסיעה בתאריך זה?”, which names the route, date and time and says “אי אפשר להחזיר אותה.” When passengers are booked on that ride (or on the other leg that day, if she includes it), it adds “יש נוסעות רשומות. עדכני אותן על השינוי.”

**Driver side**

- The card shows “בוטלה לתאריך זה”, and a toast says “הנסיעה בוטלה לתאריך זה”; cancel and add-passenger controls disappear.
- Other dates of the route are unchanged.
- A one-time ride moves to “מסלולים מבוטלים” in my routes.

**Passenger side**

- Booked passengers see “הנהגת ביטלה את הנסיעה” on the ride in my rides, and can no longer cancel it themselves.
- The date disappears from search and can't be booked.
- It is never charged in payments.
- Within about 5 minutes she gets an email, “הנהגת ביטלה את הנסיעה: …”, with the driver's name and phone and that she won't be charged (A7).

**Where it shows**

Driver: dashboard card, my routes (one-time). Passenger: `/my-rides` upcoming, then history after the original departure time.

**Rules:** can't be undone (`RIDE_CANCELLED`). The driver's contact details stay visible to the passengers who were booked.

#### D3. A driver tries to cancel a ride that already left

**Trigger:** The departure time has passed.

**Driver side**

The cancel button no longer shows on that card. If a page left open still offers it, the attempt is refused with “הנסיעה כבר יצאה — אי אפשר לבטל.”

**Passenger side**

Nothing changes; the ride counts as taken place.

**Where it shows**

Dashboard card.

#### D4. A driver adds a passenger by hand

**Trigger:** On a ride card she presses “הוספת נוסעת” and enters a name, phone, pickup and drop-off.

**Driver side**

- A toast says “המקום של ‎<name>‎ שוריין · נשארו N מקומות פנויים” (or “אין מקומות פנויים” for the last seat).
- The passenger appears on the card with “נוספה על ידך” and the phone she entered.
- She takes a seat like any booking.
- Only this driver ever sees her.

**Passenger side**

- The added person isn't connected to any account, even one with the same phone; nothing appears in anyone's my rides or payments.
- Other passengers see one seat fewer.

**Where it shows**

Driver dashboard only.

**Rules:** name 2–60 characters, Israeli phone. The form is offered only when the date isn't cancelled and seats remain. Allowed after departure, to record who rode. Refused when: the phone is the driver's own (“אי אפשר להוסיף את עצמך כנוסעת.”); a passenger who booked herself on this ride has that phone (“הנוסעת כבר רשומה לנסיעה הזו.”); the ride is full (“אין מקומות פנויים בנסיעה הזו.”); the date is cancelled or the route doesn't run that day.

#### D5. A driver adds the same guest phone again

**Trigger:** She adds a phone that already has a guest seat on the same ride and date.

**Driver side**

- Before anything is saved, the form asks in place of its buttons: “הטלפון הזה כבר רשום (‎<existing name>‎). להחליף?” with “כן, להחליף” and “חזרה”.
- “כן, להחליף”: the earlier guest booking is replaced: the new name and stops take its seat. No extra seat is used. A toast says “ההרשמה של ‎<new name>‎ עודכנה”.
- “חזרה”: nothing is saved; the form stays open with what she typed. Changing any field also drops the question.

**Passenger side**

No effect on anyone else.

**Where it shows**

Dashboard ride card.

**Rules:** phones match by digits only (050-123-4567 equals 0501234567). The database refuses to replace without the driver's confirmation (`GUEST_EXISTS`, migration 0029), so a form left open on an old page can't overwrite a booking. Like any add, the form is offered only while seats remain: on a full ride she removes the guest and adds her again.

#### D6. A driver removes a passenger

**Trigger:** She opens a passenger row on a ride card.

**Driver side**

- Passengers she added by hand have “הסרת הנוסעת”. A pop-up asks “להסיר את הנוסעת מהנסיעה?”, naming her and the ride, with “המקום שלה יתפנה.” “כן, להסיר” frees the seat, with “‎<name>‎ הוסרה מהנסיעה”.
- Passengers who booked themselves can't be removed by the driver. She can call or email them, and they cancel themselves.

**Passenger side**

Self-booked passengers are never removed by the driver.

**Where it shows**

Dashboard ride card.

#### D7. A driver gets tomorrow's passengers by email

**Trigger:** Under “מייל יומי לנהגות” on “הפרופיל שלי” she presses the button that shows the current state (“כבוי” or “פעיל”) to switch it, picks a time in 5-minute steps and presses “שמירת הגדרות המייל”. It is off until she turns it on; the suggested time is 20:00, Israel time.

**Driver side**

- Up to about 5 minutes after her time she gets one email, at her sign-in address, listing tomorrow's rides by departure time. For each ride: every active passenger's name, phone, email and boarding stop, ordered by stop, including passengers she added herself.
- If her time already passed today when she saves it, the email goes out on the next run.
- She can change the time or turn the email off at any time; a date's daily email is never sent twice (update emails, below, come on top of it).
- With “מייל עדכון על שינוי ברשימת הנוסעות” on (a second switch, shown while the daily email is on, off until she turns it on): when a passenger books or cancels a ride of that date after her last email for it went out, she gets another email within about 5 minutes. Its subject starts with “עדכון:”, and it has the full updated list with the new passengers marked “(חדשה)” and those who cancelled marked “(ביטלה)”, crossed out, with their name and boarding stop only. A passenger who cancelled shows in that one update only; one who booked and cancelled between two emails shows in neither, and one who cancelled and booked the same ride again shows once, unmarked. A ride whose last passenger cancelled shows her and “אין כרגע נוסעות בנסיעה הזו.”. Several changes between two runs come in one email.

**Passenger side**

Nothing changes. A passenger the driver added shows the name and phone the driver entered, and no email (as on the dashboard, D4).

**Where it shows**

Profile; the driver's mailbox.

**Rules:** every user sees the setting; only a driver with passengers gets an email. No email if she has no passengers tomorrow: a ride with none is left out, and so is a cancelled date. The list is a snapshot of the moment it was sent. Only a passenger's own booking or cancellation sends an update: a passenger the driver added or removed, or a date she cancelled, doesn't. A cancellation the update shows doesn't also send the driver the short cancellation email (A7); any other passenger cancellation does, if she has those on. Updates for a date continue, for rides that haven't left yet, until her daily email for the next date is sent (at her time on the ride day itself); while her daily email waits for a retry, the retry carries the current list instead. A failed send is tried again every 5 minutes, for the same ride date, until the end of that date; a retry that goes out on the ride day itself says “להיום” and lists only the rides that haven't left yet.

### E. A passenger cancels

#### E1. A passenger cancels before departure

**Trigger:** In “נסיעות קרובות” she presses “ביטול ההרשמה”, at any time before the ride leaves, and confirms in the pop-up “לבטל את ההרשמה?”, which names the route, date and time and says “המקום שלך יתפנה לנוסעות אחרות.”

**Driver side**

- The passenger disappears from that ride card; the seat is free again.
- Within about 5 minutes she gets one email. If her daily email for that date already went out with the passenger in it and her update email is on: the updated list, with the passenger marked “(ביטלה)” (D7). Otherwise: “נוסעת ביטלה הרשמה: …”, with the passenger's name and boarding stop and a link to that day on the dashboard (A7).

**Passenger side**

- “ההרשמה בוטלה”.
- The ride leaves my rides and is never charged.
- She no longer sees the driver's phone and email for it.
- Within about 5 minutes she gets an email, “ההרשמה בוטלה: …”, without the driver's phone (A7).

**Where it shows**

Passenger: notice on `/my-rides`. Driver: `/dashboard`. Search: the seat shows as free again.

**Rules:** it asks once (“חזרה” or Esc changes nothing). Every cancellation is treated the same, however close to departure. There is no late-cancellation notice or charge.

#### E2. A passenger tries to cancel after departure

**Trigger:** The departure time has passed.

**Driver side**

Nothing changes.

**Passenger side**

The ride has moved to “היסטוריה”, which has no cancel button. If a page left open still offers it: “הנסיעה כבר יצאה — אי אפשר לבטל.”

**Where it shows**

`/my-rides`.

#### E3. A passenger wants to cancel a ride the driver already cancelled

**Trigger:** The ride shows “הנהגת ביטלה את הנסיעה”.

**Driver side**

Nothing.

**Passenger side**

No cancel button is shown; there's nothing to cancel and nothing is charged.

**Where it shows**

`/my-rides`.

### F. Removing routes

#### F1. A driver removes a route that has upcoming bookings

**Trigger:** On an active route she presses “הסרת המסלול”. A pop-up asks “להסיר את המסלול?”, naming the route, its schedule and time, with “אי אפשר להחזיר אותו.” Only when passengers are booked on its upcoming dates (and the other leg's, if she includes it) does it add “יש נוסעות רשומות. עדכני אותן על השינוי.” She confirms with “כן, להסיר”.

**Driver side**

- The route disappears from my routes and from the dashboard.
- It can't be restored.

**Passenger side**

- Every upcoming booked date is marked as cancelled by the driver: “הנהגת ביטלה את הנסיעה” in my rides.
- Each booked passenger gets the email of D2, one per passenger listing all her cancelled dates (A7).
- Those dates are never charged.
- The route leaves search.

**Where it shows**

Passenger: `/my-rides`. Rides that already departed stay as they were, in history and payments.

#### F2. A driver tries to remove a one-time ride that already took place

**Trigger:** Its date and departure time have passed.

**Driver side**

It sits under “היסטוריה” with no way to remove or edit it. A direct attempt is refused with “הנסיעה כבר התקיימה ונשמרת בהיסטוריה — אי אפשר להסיר אותה.”

Its only action is “שכפול נסיעה”: `/routes/new?copy=[id]` opens the new-route editor filled with its details and stops. All of them can be changed, including the group and the ride type, and the date starts empty. If its group was hidden since, the first visible group is selected instead. Saving publishes a new route under the B1/B2 rules; the original ride stays in history unchanged.

Active routes, recurring and one-time, have the same “שכפול נסיעה” action next to their edit link. The copy is a separate new route; the original stays active and unchanged. Cancelled rides can be copied too (F3).

**Passenger side**

Her history and payments for that ride are kept.

**Where it shows**

`/routes?tab=history`, newest ride first.

#### F3. A one-time ride is cancelled for its date

**Trigger:** After D2 on a one-time ride.

**Driver side**

It moves to “מסלולים מבוטלים”, newest date first, with no remove or add-stops buttons, and stays there after its date. Its only action is “שכפול נסיעה”, as in F2: it opens the new-route editor filled with its details, and saving publishes a new route; the cancelled ride stays cancelled.

**Passenger side**

As in D2.

**Where it shows**

`/routes?tab=cancelled`.

**Note:** hiding the buttons is done in the page only; the database doesn't block removing a cancelled ride.

### G. After the ride

#### G1. A ride reaches its departure time

**Trigger:** The clock passes the ride's date and time, in Israel time.

**Driver side**

- The cancel button disappears from that card.
- Once every active ride of that day has left, the day shows “שעת היציאה עברה”.
- A one-time ride moves from active to history in my routes.

**Passenger side**

- The booking moves from upcoming to history in my rides.
- It appears in payments as a charge (unless the driver cancelled that date).
- The ride leaves search and can't be booked.

**Where it shows**

`/dashboard`, `/routes`, `/my-rides?tab=history`, `/payments`. Pages update on the next load.

#### G2. A passenger marks a ride as paid

**Trigger:** On payments she taps a ride's “לא שולם” pill.

**Driver side**

Nothing; the driver never sees payment marks.

**Passenger side**

- The pill switches to “שולם” at once.
- The month's paid and left-to-pay amounts and the per-driver balance update.
- Tapping again switches it back.

**Where it shows**

`/payments`: “סיכום תשלומים אישי” and “יתרה לפי נהגת”.

**Rules:** the month list covers this month and the 3 before; the per-driver balance covers all months. Each ride is charged at the price saved on its booking.

### H. Admin

#### H1. An admin adds a group or changes its places

**Trigger:** On group management she picks an origin and a destination from the list of places (H6). A new group is created in both directions at once, there and back (“נוצרו שתי קבוצות — הלוך וחזור”); if one direction already exists, only the other is added (“נוצרה קבוצה אחת — הכיוון השני כבר היה קיים”). Editing a group changes that one direction only.

**Driver side**

A new group becomes selectable in the route editor. A group given another place shows its new name on all existing routes.

**Passenger side**

The group appears in the search filter; a changed group shows its new name everywhere, including past bookings.

**Where it shows**

`/admin/groups`, route editor, search filter, every ride card and booking row.

**Rules:** origin and destination must be different places (“היעד חייב להיות שונה מנקודת המוצא”; two neighborhoods of one city are different places); a group that already exists in both directions is refused with “הקבוצה הזו כבר קיימת.” With fewer than two places on the list, the dialog says “קודם הוסיפי לפחות שני מקומות לרשימה.” and can't be saved. A place in a city without a map area can still be used, but its map isn't limited.

#### H2. An admin hides a group

**Trigger:** She switches a group to hidden.

**Driver side**

Drivers can't pick it for new routes. Existing routes in it keep running and stay on their dashboards and in my routes.

**Passenger side**

- Its rides disappear from search and the filter.
- Existing bookings stay.
- A ride page opened from a saved link shows “הנסיעה אינה זמינה” and can't be booked.

**Where it shows**

`/admin/groups`; search no longer lists it.

**Rules:** the database refuses a booking in a hidden group (`RIDE_UNAVAILABLE`, migration 0027). The driver can still add passengers by hand to her existing rides in it. Showing the group again reopens booking.

#### H3. An admin deletes a group

**Trigger:** She presses “מחיקת הקבוצה” and confirms in the pop-up “למחוק את הקבוצה?”, which names the group. A toast says “הקבוצה נמחקה”.

**Driver side**

Only possible if no route ever used it. Otherwise: “יש מסלולים בקבוצה הזו — אפשר להסתיר אותה במקום למחוק.”

**Passenger side**

An unused group simply disappears from the filter.

**Where it shows**

`/admin/groups`.

#### H4. An admin gives a user a personal code

**Trigger:** She adds an address under “כניסה עם קוד אישי” on the admin page.

**Result**

- The address gets an account right away, unless it already has one, and appears on the list.
- Its code shows once on her screen, for her to pass on. It isn't emailed to anyone and can't be looked up later.
- “קוד חדש” replaces a lost or leaked code; the old one stops working at once.
- “הסרת הכתובת” asks in a pop-up, “להסיר את הכתובת?”, naming the address, then stops sign-in with the code (“הכתובת הוסרה”). The account, its rides and any open session stay.

**Rules:** only admins see or change the list, and nobody can read a code: only its hash is stored. An address already on the list is refused.

#### H5. An admin sees the site-wide totals

**Trigger:** She opens the admin page.

**Result**

- Today: passengers traveling (“נוסעות שיוצאות היום”) and rides departing (“נסיעות יוצאות היום”).
- To date: rides that departed with passengers (“נסיעות שיצאו עם נוסעות”) and passengers who traveled (“נוסעות שנסעו עד היום”).
- Users in the system (“משתמשות במערכת”): those who finished sign-up.
- Active routes (“מסלולים פעילים”), the drivers who have one (“נהגות עם מסלולים”), and visible groups (“קבוצות פעילות”). Each group row shows its own count of active routes.
- Who has each email on (migration 0045): the emails about her own rides (“נוסעות שמקבלות מייל על הרשמה וביטול נסיעה”, A7), the driver's daily email (“נהגות שמקבלות מייל יומי על הנוסעות שנרשמות”, D7), and its update about a passenger who joins or cancels (“נהגות שמקבלות מייל עדכון על שינוי ברשימת הנוסעות”). Only users who finished sign-up count. The ride emails are on until a user turns them off, so they include users who never opened the setting; the update counts only while the daily email is on too, since it's sent only with it.
- Passengers with a ride alert on (“נוסעות עם התראה פעילה במייל על נסיעה מתאימה”, C10, migration 0054): users who finished sign-up and have at least one alert that hasn't expired, each counted once however many alerts she has. An expired alert stays in the database until she next saves one, but isn't counted.

**Rules:** only admins can read the totals. Each active booking counts as one passenger on one ride, guests included, so a round trip counts twice. Dates the driver cancelled aren't counted. Today's rides include every scheduled ride, booked or not; a ride counts as departed only if it had at least one passenger, since a ride that left empty leaves no record. A route is active as in its driver's “מסלולים פעילים” tab: not removed, and not a one-time ride that took place or was cancelled for its date. The totals leave out routes in hidden groups, which can't be booked; a hidden group's row still shows its own count. Days follow Israel time.

**The next 7 days (“נוסעות בשבוע הקרוב”, migration 0046):** above the weekly activity, one tile a day from today (“היום”, marked in lime) through “מחר” to 6 days ahead, each with its date, how many passengers joined that day's rides, a bar of the share of its seats they took, and its rides and free seats (“3 נסיעות · 5 מקומות פנויים”, or “מלא”); a day with no rides says “אין נסיעות”. A line above sums the 7 days (“סה״כ N נוסעות ב־M נסיעות”). Rides are counted as in “נסיעות יוצאות היום”: every scheduled ride, booked or not, leaving out dates the driver cancelled and removed routes; today includes rides that already left. Passengers are those rides' active bookings, guests included, so a round trip counts twice. On phones each day is a row.

**Weekly activity (“פעילות שבועית”, migrations 0042, 0044 and 0054):** under the next 7 days, a table with four counts: new users (“משתמשות חדשות”), users who came in without a route (“נוסעות שהן לא נהגות”), everyone who came in (“כל מי שנכנסה לאתר”), and passengers who traveled (“נוסעות שנסעו עם נהגת”). Newest first, its rows are: each day of this week from Sunday to today (today on top as “היום”, the days marked in lime); this week so far (“סה״כ השבוע”); then each whole week before it, Sunday to Saturday (“22.11–28.11”), back to the week of 27.10.2026 (from Sunday 25.10). A last row, “סה״כ”, covers all of it. Every row is the sum of its days: a user counts once for each day she came in, so the weeks and the totals add up (“בכל שורה, ובסה״כ, כל משתמשת נספרת פעם אחת לכל יום”). Only users who finished sign-up count. A user comes in on a day she opens the site while signed in, whether she typed her password that day or was still signed in; the app records it the first time each day. A user is without a route on a day if she hadn't added any route by the end of it, removed ones included. Passengers are counted on the ride's date as in “נוסעות שנסעו עד היום”: each active booking on a ride that has left, guests included, so a round trip counts twice, and a date the driver cancelled is left out; today counts only rides that have left so far. Unlike visits, every past day is complete. Days before 0042 was run are rebuilt from what Supabase Auth kept (sign-ins, token refreshes, sessions), which is partial, so they may count fewer people than came in.

#### H6. An admin keeps the list of places

**Trigger:** On group management, under “מקומות”, she adds a place (“מקום חדש”: a city and a neighborhood or area), renames one, or deletes one.

**Result**

A new place can be picked as a group's origin or destination. A renamed place renames every group that uses it, everywhere, including past bookings. Each row shows how many groups use the place. The places are listed by city, each city folding open to its neighborhoods; “פתיחת הכל” and “סגירת הכל” above the list open or fold every city.

**Where it shows**

`/admin/groups`; through the groups, every screen that shows a group.

**Rules:** city and neighborhood are each 2–40 characters, and the city has no comma; spaces around them are trimmed. A place already on the list is refused with “המקום הזה כבר ברשימה.” Only a place no group uses can be deleted: its “מחיקת המקום” appears only then, and asks first in a pop-up naming the place (“המקום נמחק” after); the database refuses the rest with “יש קבוצות עם המקום הזה, ולכן אי אפשר למחוק אותו.” Only admins change the list; everyone signed in can read it (migration 0040).

### I. Support and errors

#### I1. A user sends a message through the contact form

**Trigger:** She presses “צרי קשר” in the top bar and sends a message.

**Driver side**

Same for drivers.

**Passenger side**

The message is emailed to the support address, with her email as the reply address. If sending fails, she sees a general error.

**Where it shows**

Top bar dialog. The support inbox receives it; nothing is stored in the app.

**Rules:** signed-in users only. No limit on how many messages one user can send.

#### I2. A page can't load its data

**Trigger:** The database is unreachable, or an unexpected error happens.

**Driver side**

Same screen for both.

**Passenger side**

“לא הצלחנו לטעון את הנתונים”, with the support email and “ניסיון חוזר”, which loads the page's data again. This includes a signed-in user whose profile can't be read for a moment: she stays signed in and sees this, rather than being sent to sign-in as if she had never finished signing up. If the whole site fails: “משהו השתבש”.

**Where it shows**

In place of the page.

## 5. Who sees what

*These limits are enforced by the database's access rules, not only by the screens.*

| Information | The driver | A booked passenger | Other users |
|---|---|---|---|
| Driver's name, vehicle, routes, note | Yes | Yes | Yes |
| Driver's phone and email | Own | While her booking is active (including dates the driver cancelled); the phone also in her booking and cancelled-date emails (A7), which stay in her mailbox | No |
| Passenger's name, phone, email | For passengers booked on her rides (also in her daily email, D7, which stays in her mailbox). When one cancels, her name and boarding stop by email (A7, and the update email, D7) | Own only | No |
| Who else is booked on a ride | Yes | No, only the number of free seats | No |
| Guests the driver added | Name and phone she entered | No | No |
| Paid / unpaid marks | No | Own only | No |
| Recent searches (C9) | No | Own only | No |
| Site totals (members, active routes) | Yes | Yes | Yes, including signed-out visitors; totals only |
| Ride groups and the list of places | Yes | Yes | Every signed-in user; only admins change them (H1, H6) |
| Site-wide ride totals (H5) and the personal-code list (H4) | No | No | Admins only; codes are stored only as a hash, so nobody can read them |

## 6. Booking and ride states

*How each combination looks on each side. "Departed" means the ride's date and time have passed.*

| State | Passenger: my rides | Passenger: payments | Driver: dashboard | Search |
|---|---|---|---|---|
| Active, before departure | Upcoming, with cancel button and driver contact | Not yet | Listed with contact details | Counts as a taken seat |
| Active, departed | History | Charged | Listed; no cancel button | Not listed |
| Driver cancelled the date, before departure | Upcoming, “הנהגת ביטלה את הנסיעה”, no cancel button | Never | Card marked “בוטלה לתאריך זה” | Not listed |
| Driver cancelled the date, departed | History, same label | Never | Card marked cancelled | Not listed |
| Driver removed the route | Upcoming dates marked cancelled by the driver | Never for those dates | Not shown | Not listed |
| Passenger cancelled | Not shown | Never | Not shown; seat free | Seat free |
| Guest added by driver | Not in anyone's | Not in anyone's | Listed, “נוספה על ידך” | Counts as a taken seat |

## 7. Messages reference

*Messages shown when the database refuses an action. The code is what the database raises.*

| Code | Shown to | Message | When |
|---|---|---|---|
| `RIDE_FULL` | Passenger / driver | “הנסיעה התמלאה — אין יותר מקומות פנויים.” / “אין מקומות פנויים בנסיעה הזו.” | No seat left |
| `ALREADY_BOOKED` | Passenger / driver | “את כבר רשומה לנסיעה הזו.” / “הנוסעת כבר רשומה לנסיעה הזו.” | Same passenger on the same ride |
| `RIDE_UNAVAILABLE` | Passenger / driver | “הנסיעה אינה זמינה יותר (בוטלה או שכבר יצאה).” / “הנסיעה בוטלה או לא מתקיימת בתאריך הזה.” | Cancelled, removed, not running that day, or (for passengers) departed |
| `OWN_RIDE` | Passenger / driver | “אי אפשר להירשם לנסיעה שאת נוהגת בה.” / “אי אפשר להוסיף את עצמך כנוסעת.” | Driver booking her own ride |
| `INVALID_STOP` | Both | “יש לבחור תחנת איסוף ותחנת הורדה מהרשימה.” | Stop not on the route |
| `BOOKING_NOT_FOUND` | Both | “ההרשמה לא נמצאה או שכבר בוטלה.” | Cancelling a booking that isn't hers or is already cancelled |
| `RIDE_DEPARTED` | Both | “הנסיעה כבר יצאה — אי אפשר לבטל.” | Cancelling after departure |
| `RIDE_CANCELLED` | Driver | “הנסיעה בוטלה לתאריך הזה, ואי אפשר להחזיר אותה.” | Undoing a date cancellation |
| `RIDE_PAST` | Driver | “הנסיעה כבר התקיימה ונשמרת בהיסטוריה — אי אפשר להסיר אותה.” | Removing a one-time ride that took place |
| `ROUTE_LOCKED` | Driver | “כבר נרשמו נוסעות למסלול, ולכן אי אפשר לשנות אותו — אפשר רק לערוך את ההערה ולהוסיף תחנות.” | Editing a booked route beyond its note and new stops |
| `INVALID_PASSENGER` | Driver | “יש להזין שם וטלפון.” | Bad guest name or phone |
| `ALERT_LIMIT` | Passenger | “הגעת למגבלה של 3 התראות פעילות — בטלי התראה קיימת כדי להוסיף חדשה.” | Saving a 4th ride alert (C10) |
| `ALERT_DUPLICATE` | Passenger | “כבר יש לך התראה עם אותם מקומות, תאריכים ושעות.” | The same places and ranges as one she has |
| `INVALID_ALERT` | Passenger | “יש לבחור מקום יציאה, יעד ותאריכים תקינים.” | No places, a past date, or a start after the end |
| `GUEST_EXISTS` | Driver | Not shown as an error: the form asks “הטלפון הזה כבר רשום (…). להחליף?” | Adding a guest phone that already has a seat on that ride and date (D5) |

## 8. Not in the system

*Things a reader might expect, and how the app behaves instead.*

| Topic | Current behaviour |
|---|---|
| Notifications and mailing | Email only, within about 5 minutes, never instantly: the emails about her own rides (A7), ride alerts (C10), and the optional daily email of tomorrow's passengers, for drivers (D7). No reminder before an alert expires, nothing when a matching ride fills up, no price filter on alerts. No reminders before a ride, no push notifications, SMS or WhatsApp, and nothing about passengers the driver added. Coordination is by phone. |
| Reports, suspending accounts, removing others' rides | No screens. Reports arrive through the contact form or by email; the terms reserve these rights, and they are carried out by hand in the database. |
| Consent records | The sign-in consent to the terms and the privacy policy isn't saved, and existing users aren't asked again. |
| Paid subscriptions | None. The terms allow adding paid features later. |
| Account deletion | By request to support; there's no self-service deletion and no automatic deletion. |
| Navigation buttons (Waze, Google Maps) | None, for drivers or passengers. Stops appear by name and on the route map. |
| Return rides | Only the outbound ride exists. Drivers set no return time. |
| Per-date time changes | Removed. A ride always leaves at its route's time. |
| Late cancellations | Removed. Every passenger cancellation is regular and free. |
| Editing a route | Not possible after publishing, except editing the note and adding stops. |
| Driver's ride history | One-time rides that took place are under “היסטוריה” in my routes. Past dates of a recurring route are not listed there; past weeks are visible through the dashboard's date picker. |
| Vehicle before driving | Not required. Any user can publish routes without vehicle details. |
| Removing a cancelled one-time ride | Hidden in the page, not blocked by the database. |
| Contact form limits | No limit on messages per user. |
| Live updates | Screens show the state when loaded; they don't refresh on their own when the other side acts or a ride departs. |
| AI or a chat assistant | None. Smart search (C8) reads a sentence by fixed rules in the browser; nothing is sent to an AI service. |


