@AGENTS.md

# Working on the YourWay (“בדרך שלך”) site

## Development

### Before writing code
- Read the relevant specification in `docs/`: `SPECIFICATION.md` (the scenarios), `CANCELLATION-SPEC.md`, `RETURN-TRIP-SPEC.md`. If a request contradicts the specification, ask before changing anything.
- The Next.js version here differs from the one you know: check `node_modules/next/dist/docs/` before using any Next.js API.
- Use what the project already has: the `components/ui` components (Select, DatePicker, TimePicker, ModalForm, ConfirmAction, Toast), validation in `lib/validation` (Zod + React Hook Form), date-fns for dates, lucide-react for icons, Leaflet for maps.
- Styles are written in `app/globals.css` and `app/yourway.css`. Tailwind is used only to reset the browser's default styles, and there are no shadcn/ui components.

### Database
- Every database change is a new migration in `supabase/migrations`. Never change a migration that has already run.
- After a new migration: update `supabase/setup.sql` (built from all the migrations) and the run list in the README.

### Wording
- A wording change is made only for consistency, and to make the text more correct, precise and clear.
- Consistency: the same term for the same thing across the whole site, as it appears in `docs/text-map.md`.
- Before deciding on any wording (new text or a change to existing text), show me the proposed wording and ask whether it is good or should be changed.
- New text or a wording change: update `docs/text-map.md` too.

### Secure development
- All user input is validated on the server (Zod in `lib/validation`), even if it was already checked in the browser.
- Every server action checks that the user is signed in and allowed to perform the action (passenger, driver, admin), and doesn't trust what the browser sent (IDs, prices, role).
- Data access goes through `lib/supabase/server.ts`, with the user's permissions and RLS. `lib/supabase/admin.ts` (the secret key, bypasses RLS) is used only where it is truly required, and only in server code.
- A new table: RLS enabled with an explicit policy. A new database function: `revoke` from `anon` and `public`, and `grant` only to whoever needs it. Inside a `security definer` function, check who the caller is and what she is allowed to do.
- Error messages don't reveal information: no technical details, and not whether an email address or a user exists in the system.
- Keys and secrets only in environment variables. A variable starting with `NEXT_PUBLIC_` reaches the browser, so it must never hold a secret.
- Don't weaken the security headers (CSP and others) in `next.config.ts` or the public pages in `lib/supabase/proxy.ts`, except with an explanation and approval.
- Don't render HTML that came from a user (`dangerouslySetInnerHTML`), and don't build SQL from strings.

### Accessible development (Israeli Standard 5568, level AA)
- Every new component is accessible from the start, not fixed at the end.
- Every field has a label, and every button and link a name that includes its visible text. An icon without text has an `aria-label`.
- Everything works by keyboard alone: Tab, Enter, Space, Escape, and the arrow keys in lists, date and time pickers, and choices among several options. Checkboxes are ticked with Space or Enter. Focus is always visible.
- A pop-up or list that closes puts focus back where it was opened from. An open pop-up keeps focus inside it.
- Contrast of at least 4.5:1 for normal text, and 3:1 for large text and field borders.
- Don't rely on color alone: a state such as “full” or “error” is also conveyed in words or with a symbol, not only by a red or grey color.
- Error messages are written in words next to the field and read out by screen readers (`role="alert"`). Notices about actions are read out (`role="status"`).
- Links within text are also distinguished by an underline, not only by their color. (The Tailwind reset removes the browser's underline, so add it in the CSS.)
- Correct structure: one `h1` per page, headings in order, landmarks (`main`, `nav`, `header`, `footer`), and the “דילוג לתוכן הראשי” skip link.
- The layout works on a phone and at 200% zoom, and respects the reduced-motion setting.
- Use the accessible components that already exist in `components/ui` instead of building new ones.
- A new page: add it to the axe check in `tests/e2e/accessibility.spec.ts`.
- The accessibility statement (`app/accessibility/page.tsx`) must describe only what really exists on the site. When something changes, update it and its date.

### Clean code: no dead code and no duplication
- Before writing a function, component or type, search the project for an existing one and use it.
- Code that repeats in two or more places moves to a shared function or component.
- Leave no dead code: unused functions, components, files, imports, variables and CSS rules, or commented-out code. `npm run knip` finds some of it.
- Tests: before writing a test, search for whether the behavior is already tested. Don't write two tests that check the same thing. If there is duplication, merge it, and keep the test at the right level (unit, integration or e2e).
- A test that is no longer relevant because the behavior changed: update or delete it as part of the change, and say so in the report.

### Updating the specification documents
- Every behavior change is recorded in the existing specification document that describes it: `docs/SPECIFICATION.md`, `docs/CANCELLATION-SPEC.md`, `docs/RETURN-TRIP-SPEC.md`, `docs/text-map.md`, and the README for setup, running and migrations.
- Update the existing section in place; don't add a new document, and don't write the same thing in two places.
- If the code and the specification disagree and it isn't clear which is right, ask.

### After a change
- Update the specification documents (see above).
- A security review of every new development, before declaring “done”: go over the new and changed code and check permissions (who can read and change what), server-side input validation, RLS and permissions on new functions, information exposed in messages and responses, secrets in the code, and actions that can be triggered again and again without limit. Report what was checked and what was found. If a problem is found, fix it or ask.

### Temporary files
- Create temporary files (scripts, notes, outputs) in the session's scratchpad folder, not in the project.
- When a temporary file must be in the project (a temporary Playwright config, a separate build folder such as `.next-e2e-*` or `.next-build-*`), delete it as soon as it is no longer needed, and in any case before declaring “done”.
- Files that tools change by themselves while running (for example `supabase/.temp/cli-latest`, which `npx supabase` updates) are restored to their committed version, so they don't show up as changes.
- Before declaring “done”, check `git status` and make sure no file or folder you created or changed by accident is left behind.

## Tests

### Approval before running
- Don't start running tests until you have confirmed with me that they can be started once development is finished.
- When development is finished, ask: “Development is finished. May I start running the tests?” and wait for the answer.

### Before starting
- Read `package.json` and use the commands and test library that already exist. Don't install a new library without approval.
- The project's commands:
  - `npm test`: unit tests (Vitest)
  - `npm run test:integration`: database tests (Vitest + local Supabase)
  - `npm run test:e2e`: browser tests (Playwright + local Supabase)
  - `npx tsc --noEmit`: type check
  - `npm run lint`: lint
  - `npm run build`: build
  - `npm run knip`: unused code and files
- Integration and e2e tests need Docker and `npx supabase start`. More details in the README.

### During development
- Work in small steps.
- For every new behavior write a test: a valid case, an invalid case and an edge case. Don't run it before approval.

### After approval
- A failing test: find the cause. Don't delete it, skip it, or change the expectation just to make it pass.
- If the same test still fails after 3 fix attempts, stop, explain and ask.

### Before declaring “done”
- Run all the tests, the type check, lint, knip and build (as defined in the project).
- Report briefly: which commands you ran, how many passed, how many failed, what wasn't checked, and what came up in the security review.
- Don't claim something works if you didn't run it.

### At the end
- When everything is wrapped up, give me a comment of up to 20 words summarizing the work.

### Safety
- Tests run only against a development or test environment. Never against the real database.
- Don't send real emails in tests. Use a mock.
- Don't print keys or passwords, and don't put them in code.
- Don't commit, push or deploy without approval.
- Don't run commands in watch mode that never end.
