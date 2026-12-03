---
"@medalsocial/booking": minor
---

The booking wizard no longer moves the page under the visitor while things load or fail:

- The restore gate (a refreshed confirmation, a replayed submission, a Vipps return) holds a skeleton of the screen it will land on — the confirmation (no wizard header), the details form, or the time step — instead of one header-and-four-cards shape for all of them. The inline script now marks the root `data-restoring="confirmation" | "details" | "when"`, and the server's HTML carries one hidden skeleton per target. New core export `restoreTargetInStorage` (with the `RestoreTarget` type) names the target; `restorePendingInStorage` is unchanged for callers.
- The wizard's error on the «who» and service steps is drawn over the page (fixed, above the sticky summary bar) instead of being inserted above the step, so it no longer pushes the step down under the finger. `classNames.wizard.alert` still styles the message.
- The time step's skeleton is handed the step's own `soonest`, `dayFullness` and `layout` and a daypart count. With `@medalsocial/meda` 3.20.0 or later it draws the «free soon» row, the days column at `md` and the week grid at `lg`; an older meda ignores the extra props.
