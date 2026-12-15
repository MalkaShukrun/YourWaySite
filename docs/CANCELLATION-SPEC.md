# Cancellations — specification

*Status: **implemented** (13 Dec 2026). Decisions are in §8.*

- **Goal:** every cancellation on the site looks and behaves the same. There is one kind of button, shaped like “עריכה”, and a pop-up that names the item and asks before anything is cancelled, removed or deleted.
- **Covers:** the places in §5, every action on the site that cancels, removes or deletes something that is saved. Nine of them ask in a pop-up; recent searches (#3) are deleted one at a time by a ✕, with no pop-up (decision 5).
- **Written against:** the `YourWaySite` code of 13 Dec 2026 (migrations 0001–0056), `docs/SPECIFICATION.md` and `docs/RETURN-TRIP-SPEC.md`.
- **Unchanged:** what each action does, who may do it and when (departed rides, cancelled dates and so on), the emails it sends and the database. Only the button, the confirmation and the wording changed.

---

## 1. Before

Each place was built on its own, so they differed:

- **Button:** most were `btn-ghost`, red text with no border, unlike “עריכה” (`btn-secondary`, bordered) beside them. “ביטול הקישור” and the personal-code “הסרה” were `btn-secondary`.
- **Confirmation:** six places asked first, inline (`ConfirmInline`). Four acted on one click: cancelling a booking, cancelling an alert, removing a personal-code address and deleting recent searches.
- **Wording:** the button that backed out of a confirmation said “ביטול”. So “לבטל את הנסיעה?” offered both “כן, לבטל” and “ביטול”, which mean opposite things. Cancelling a booking with its partner said “חזרה” instead. Confirm labels varied (“כן, לבטל את הקישור”, “כן, לבטל”), and pending labels used both “...” and “…”.
- **After success:** some showed a toast, some only changed the card.

## 2. Words

Each action uses one of three verbs, by what happens to the thing:

| Verb | When | Used for |
|---|---|---|
| **ביטול / לבטל** | Something planned or running stops; it stays on record as cancelled. | A booking, an alert, a ride date, the link between two legs |
| **הסרה / להסיר** | Something is taken off a list; its history stays. | A passenger the driver added, a route, a personal-code address |
| **מחיקה / למחוק** | Something is erased. | A group, a place, a recent search |

The word **“ביטול” on a button is kept for cancellations only.** Buttons that close a form without saving were renamed (§6).

## 3. The button

One button for every cancellation, the same everywhere:

- **Shape:** the same as “עריכה” (`btn btn-secondary`): white background, the same 1px light border, height, padding, corner radius and font size.
- **Color:** the text is red (`#b65c50`), which is the only difference from “עריכה”. On hover the border turns `#e3b8b1` and the background `#fbf1ef`. *(Decision 1.)*
- **Icon:** none, like “עריכה”.
- **Label:** the verb's noun and what it acts on, such as “ביטול ההרשמה” or “הסרת המסלול” (§5). It is never a bare “ביטול”.
- **Place:** where the old button was, after the row's other buttons (“עריכה” first). In “הנסיעות שלי” it has a column of its own at the row's far end from a 1000px-wide list, and sits under the driver's details when narrower.
- **Not offered:** when the action isn't possible (the ride departed, the date is already cancelled, the group has routes), the button doesn't show.

## 4. The pop-up

### 4.1 What it looks like

Pressing the button opens a pop-up over the page, the site's small modal (`modal-card small-modal`) on a dimmed background. *(Decision 4.)* Every pop-up has the same parts in the same order, and each part shows only when it has something *(Decision 8)*. From the top:

1. **A red warning icon.**
2. **The question** as its title: “ל<verb> את <object>?”, such as “לבטל את ההרשמה?”.
3. **The item**, in a grey box, so it's clear what is affected even though the pop-up covers the row:
   - a bold line naming it (the route, the passenger, the group, the address);
   - under it, the details that tell it apart (the date and departure time, the schedule, the alert's dates and times).
4. **A consequence sentence**, where §5 gives one: “אי אפשר להחזיר אותה.”
5. **A warning**, in the red alert style, under the sentence: what she should do first. Today only #4 and #6 have one: “יש נוסעות רשומות. עדכני אותן על השינוי.”, when passengers are booked.
6. **A checkbox**, for the other leg of a return trip (#1, #4, #6), always unchecked to start.
7. **Two buttons side by side**, of equal width and at least 44px tall:
   - **“כן, לבטל” / “כן, להסיר” / “כן, למחוק”**, with the same look as the cancel button (§3). This is the only button that acts.
   - **“חזרה”**, a regular `btn-secondary` (green text), which closes the pop-up and changes nothing.

### 4.2 Behavior

| State | What happens |
|---|---|
| **Closed** | The cancel button. |
| **Asking** | The pop-up. Focus moves to “חזרה”, so an accidental Enter changes nothing. Tab moves only between the pop-up's buttons and checkbox. **Esc**, “חזרה” or a click on the dimmed background closes it and puts focus back on the cancel button. Only one pop-up can be open at a time, since it covers the page. |
| **Working** | After “כן, …”, that button shows **“מבטל...” / “מסיר...” / “מוחק...”**. Both buttons and any checkbox are disabled, and Esc or a click outside does nothing, so she can't back out halfway. |
| **Done** | The pop-up closes, a toast shows the result (§5), and the page updates: the row leaves the list or shows its new status. Actions that reload the page with a notice (#1, #2, #7) show that notice instead. |
| **Failed** | A toast shows the error message. The pop-up closes, focus returns to the cancel button, and any checkbox goes back to its default, so she can try again. |

The toast is shown by the app shell (`ToastHost`), so it stays even when the row that asked leaves the page.

### 4.3 Accessibility

- The pop-up is a `role="alertdialog"` with `aria-modal`. It is named by its question and described by the item and the sentence, so a screen reader reads all three when focus lands on “חזרה”.
- Toasts are read out (`role="status"`).
- The keyboard alone is enough: Tab moves inside the pop-up, Enter or Space presses a button, and Esc backs out.

## 5. Every place

Confirm and pending labels follow the verb (§4.1–4.2).

| # | Who · where | Before | Button | Question · item · sentence | Warning · checkbox | Toast after |
|---|---|---|---|---|---|---|
| 1 | Passenger · “הנסיעות שלי”, upcoming row | “ביטול”, **one click**; with a same-day partner booking, a choice of “ביטול ה<leg> בלבד” / “ביטול הלוך וחזור” / “חזרה” | **ביטול ההרשמה** | “לבטל את ההרשמה?” · the route, then “<date> · יציאה ב־<time>” · “המקום שלך יתפנה לנוסעות אחרות.” | With a same-day partner booking: ☐ “לבטל גם את ההרשמה לנסיעת ה<other leg> באותו יום”, **unchecked** *(Decision 2)* | “ההרשמה בוטלה” (the page's notice; the partial-cancel notice is unchanged) |
| 2 | Passenger · “ההתראות שלי”, beside “עריכה” | “ביטול”, **one click** | **ביטול ההתראה** | “לבטל את ההתראה?” · the places at each end, then its dates and times (or “כל תאריך וכל שעה”) · “לא יישלחו לך עוד מיילים עליה.” | — | “ההתראה בוטלה” (the page's notice) |
| 3 | Passenger · smart search, recent-searches list | “ניקוי החיפושים האחרונים” (all of them), **one click** | **✕ beside each search** (named “מחיקת החיפוש: <the search>” for screen readers); no button for all of them | **No pop-up** *(Decision 5)*: the ✕ deletes that search only, at once | — | — (the search leaves the list) |
| 4 | Driver · dashboard ride card | “ביטול הנסיעה לתאריך זה בלבד”, asks inline | **ביטול הנסיעה לתאריך זה בלבד** | “לבטל את הנסיעה בתאריך זה?” · the route, then “<date> · יציאה ב־<time>” · “אי אפשר להחזיר אותה.” | Warning, only when passengers are booked on what would be cancelled (this ride that day, plus the other leg if its box is ticked): “יש נוסעות רשומות. עדכני אותן על השינוי.” *(Decision 7)* · With a partner that runs that day: ☐ “לבטל גם את נסיעת ה<other leg> באותו יום”, **unchecked** *(Decision 6)* | “הנסיעה בוטלה לתאריך זה” |
| 5 | Driver · dashboard, passenger she added | “הסרה”, asks inline | **הסרת הנוסעת** (named “הסרת הנוסעת <name>” for screen readers) | “להסיר את הנוסעת מהנסיעה?” · her name, then the route, date and time · “המקום שלה יתפנה.” | — | “<name> הוסרה מהנסיעה” |
| 6 | Driver · “המסלולים שלי”, active route | “הסרת המסלול”, warning + asks inline | **הסרת המסלול** | “להסיר את המסלול?” · the route, then “<schedule> · יציאה ב־<time>” · “אי אפשר להחזיר אותו.” | Warning, only when passengers are booked on upcoming dates of what would be removed (this route, plus the other leg if its box is ticked): “יש נוסעות רשומות. עדכני אותן על השינוי.” *(Decision 7)* · With a removable partner: ☐ “להסיר גם את נסיעת ה<other leg>”, **unchecked** *(Decision 6)* | “המסלול הוסר” (both legs: “המסלולים הוסרו”) |
| 7 | Driver · “המסלולים שלי”, paired route | “ביטול הקישור” (with an icon), asks inline | **ביטול הקישור** | “לבטל את הקישור בין ההלוך לחזור?” · this route and its schedule, then “נסיעת ה<other leg>: <its route>, יציאה ב־<time>” · “שתי הנסיעות יישארו מפורסמות, כל אחת בנפרד.” | — | “הקישור בוטל” (the page's notice) |
| 8 | Admin · group management, a group no route used | “מחיקה”, asks inline | **מחיקת הקבוצה** | “למחוק את הקבוצה?” · the group · “אי אפשר להחזיר אותה.” | — | “הקבוצה נמחקה” |
| 9 | Admin · group management, a place no group uses | “מחיקה”, asks inline | **מחיקת המקום** | “למחוק את המקום?” · “<city>, <neighborhood>” · “אי אפשר להחזיר אותו.” | — | “המקום נמחק” |
| 10 | Admin · “כניסה עם קוד אישי”, an address | “הסרה”, **one click** | **הסרת הכתובת** (named “הסרת הכתובת <email>” for screen readers) | “להסיר את הכתובת?” · the address, then “כניסה עם קוד אישי” · “לא תהיה עוד כניסה עם הקוד האישי. החשבון והנסיעות יישארו.” | — | “הכתובת הוסרה” |

### 5.1 Notes on single places

- **#1, a pair:** the checkbox replaced the three-way choice. Like #4 and #6 it starts **unchecked**: only the leg she pressed is cancelled unless she adds the other. Checked, both bookings go to `cancelBooking` as before. If only the first booking is cancelled, the page reloads with the existing notice, “ההרשמה לנסיעה אחת בוטלה, אבל ההרשמה לנסיעה השנייה לא בוטלה: …”.
- **#2, from the email's “הסרת ההתראה” link:** the alert's row is highlighted and focus goes to its cancel button. The pop-up doesn't open by itself, so nothing is cancelled until she presses the button and then “כן, לבטל”.
- **#3, the ✕ beside each recent search:** one search per press, so it needs no pop-up and no message; she can run it again to bring it back. Details:
  - **Where:** at the row's end, after a thin line, in a 40px square of its own, so a finger choosing the search doesn't land on it.
  - **What it does:** pressing it never picks the search.
  - **Focus:** stays in the smart search box, and the list stays open. It closes by itself when the last search goes.
  - **Keyboard:** the ✕ is not a Tab stop, because the list's keyboard lives in the box (C9). Instead, Delete on the search marked with ↑ ↓ does the same.
  - **Database:** the row with exactly those filters is deleted, the places matched as a set (`forgetRecentSearch`).
- **#4:** the card shows “בוטלה לתאריך זה” in place of its controls, and the toast confirms it.

## 6. Not cancellations

These change nothing that is saved, or are confirmed another way. They have no pop-up:

| Place | Button | Why it's out | Change |
|---|---|---|---|
| Route editor | “ביטול” (back to my routes, unsaved) | Leaves a form | Renamed **“חזרה”** *(Decision 3)* |
| Dashboard, adding a passenger | “ביטול” (closes the form) | Closes a form | Renamed **“סגירה”** |
| My routes, “קישור לנסיעה קיימת” panel | “ביטול” (closes the panel) | Closes a panel | Renamed **“סגירה”** |
| Dashboard, same guest phone (D5) | “ביטול” in “…להחליף?” | Backs out of a question that isn't a cancellation; it stays inline (`ConfirmInline`) | Renamed **“חזרה”** |
| Route editor, copying the stops reversed | “ביטול” in “להחליף את התחנות ששינית?” | The same: not a cancellation, inline (`ConfirmInline`) | Renamed **“חזרה”** |
| Search filters | “ניקוי” | Empties the filters; nothing saved | — |
| Date field | “ניקוי” in the calendar | Empties the field | — |
| Smart search | ✕ in the box | Empties the box | — |
| Profile, sign-up | “הסרת הרכב” | Changes the form; saving it is the confirmation | — |
| Admin, a group | Hide / show | Can be undone at once (H2) | — |
| Idle sign-out | “להתנתק עכשיו” | Not a cancellation | — |

## 7. How it's built

- **`components/ui/ConfirmAction.tsx`** holds both pieces:
  - `ConfirmDialog`, the pop-up. It is rendered into `document.body`, traps Tab, closes on Esc or a click outside, and starts focus on “חזרה”.
  - `ConfirmAction`, the button and its pop-up. It takes:
    - the verb, which sets the confirm and pending labels;
    - the button label, and an `ariaLabel` where the row needs naming;
    - the question;
    - the item (`{ title, details }`);
    - the sentence;
    - the warning and the checkbox, each optional;
    - the action, returning `{ error? }`;
    - the success message.
- Nine places use `ConfirmAction`; recent searches (#3) have their ✕ instead, in `RecentSearchesMenu`.
- **`showToast` / `ToastHost`** (`components/ui/Toast.tsx`, in `AppShell`) show the result after the row has left the page.
- **Styles** in `app/yourway.css`:
  - `.btn-cancel`, on `btn-secondary`, used by the cancel button and “כן, …”;
  - `.confirm-dialog`, `.confirm-item` and `.confirm-dialog-buttons` for the pop-up.
- **No database or Server Action changes.** #1's checkbox maps to the `partnerBookingId` that `cancelBooking` already took.
- **Tests:** the e2e specs that press these buttons find the pop-up by its question (`confirmDialog` in `tests/e2e/support/ui.ts`). The group-deletion test in `admin.spec.ts` also checks the shared behavior:
  - focus starts on “חזרה”;
  - Tab stays inside;
  - Esc, “חזרה” and a click outside change nothing and put focus back on the button.

## 8. Decisions

Settled on 13–14 Dec 2026:

| # | Question | Decided |
|---|---|---|
| 1 | Should the cancel button's text be red, or exactly like “עריכה” (green)? | **Red**, so a destructive button is told apart from “עריכה” at a glance |
| 2 | In #1, is “cancel the other leg too” checked by default? | **No, unchecked**: only the leg she pressed is cancelled unless she adds the other. |
| 3 | Should “ביטול” on buttons that only close a form be renamed? | **Yes**: “חזרה” in the route editor, “סגירה” on in-place forms |
| 4 | Should the confirmation sit in the button's place, or in a pop-up? | **A pop-up**, for all of them but #3. A question, an item, a sentence, two buttons and sometimes a checkbox don't fit in one button's place, especially on a phone. A pop-up looks the same everywhere and is hard to miss. Since it covers the row, it names the item. |
| 5 | Recent searches (#3): one button for all of them, with a pop-up, or a ✕ beside each? | **A ✕ beside each, no pop-up** (14 Dec). She deletes just the ones she doesn't want, one per press, and the list is short (3 shown), so no button for all of them. The ✕ is tap-sized and set apart from the search so choosing never deletes. |
| 6 | The driver's “the other leg too” in #4 and #6: checked by default? | **No, unchecked, like the passenger's** (14 Dec; it was checked). Checked, one quick confirmation also cancelled or removed the other leg. Now she adds it herself. |
| 7 | The warning to tell passengers in #4 and #6: always, or only when some are booked? | **Only when passengers are booked** (14 Dec) on what would be cancelled or removed: for #4, that day's passengers of the ride (and of the other leg, once ticked); for #6, active bookings on upcoming dates the driver hasn't cancelled (`getUpcomingBookingCounts`). With nobody booked, there's no one to tell. One text for both: “יש נוסעות רשומות. עדכני אותן על השינוי.” |
| 8 | One order for every pop-up? | **Yes** (14 Dec): the item, the sentence, the warning, the checkbox, then the buttons, each part only when it has something. The warning sits under the sentence, above the checkbox; when ticking the box brings the warning, the box moves down by its height. |
