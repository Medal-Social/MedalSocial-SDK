---
"@medalsocial/booking": minor
---

The booking wizard no longer moves the page under the visitor while things load or fail:

- The restore gate (a refreshed confirmation, a replayed submission, a Vipps return) holds a skeleton of the screen it will land on instead of one header-and-four-cards shape for all of them. The inline script now marks the root `data-restoring="confirmation" | "pending" | "details" | "when"`, and the server's HTML carries one hidden skeleton per target. New core export `restoreTargetInStorage` (with the `RestoreTarget` type) names the target; `restorePendingInStorage` is unchanged for callers.
  - `confirmation` draws the confirmation (no wizard header). A submission still owed an answer is `pending`, a neutral block, because its replay can land on the confirmation or back on the wizard.
  - `details` draws the step as the site lays it out: the account gate in place of the form when `account.required` and nobody is logged in, otherwise the recap (`screens.recap`), the login row and the form. A Vipps draft with more lines than `party.maxPeople` is predicted as `when`, since `fitDraft` drops its time. Other catalogue-only changes (a lowered `maxPerBooking`, a retired extra) can still land on `when` after a `details` skeleton.
  - `when` draws the time skeleton for the restored visit's shape: one person or a party, with or without the weekend-surcharge row. The script names it on `data-restore-visit` (new core export `restoreVisitInStorage`, with the `RestoreVisit` and `RestoreShape` types), and `restoreGateScript` takes an optional `shape` (`{ maxPeople, surcharged }`) to read it.
- The wizard's error on the «who» and service steps is drawn over the page (fixed, above the sticky summary bar) instead of being inserted above the step, so it no longer pushes the step down under the finger. It has a close button (new label `wizard.alert.dismiss`, «Lukk» / «Close», and the machine action `dismissError`). `classNames.wizard.alert` still styles the message, and the new `classNames.wizard.alertOverlay` replaces the wrapper's position and layer.
- The time step's skeleton is handed the step's own `soonest`, `dayFullness` and `layout` and a daypart count. With `@medalsocial/meda` 3.20.0 or later it draws the «free soon» row, the days column at `md` and the week grid at `lg`; an older meda ignores the extra props.
