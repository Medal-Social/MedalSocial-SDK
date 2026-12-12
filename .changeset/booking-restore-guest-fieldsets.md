---
"@medalsocial/booking": minor
---

The `details` restore skeleton now reserves the name and birth-year fields of every seat step 1 did not name (a guest child or a second grown-up; not the first grown-up or a logged-in parent's saved child), bare for a single line and in a fieldset per line for a party, so the form no longer grows when a restored draft finishes loading.

- The gate script lists those seats on `data-restore-guests` (`"solo"` for the single line, otherwise the seat numbers, `"1 2"`, up to `RESTORE_GUESTS_MAX`).
- New core exports `restoreGuestsInStorage` (also on `createRestoreGate`), the `RestoreGuests` type and `RESTORE_GUESTS_MAX` (6). `RestoreShape` takes an optional `family` (the logged-in parent's children's `personId`s) to read it.
- Note for 0.17.0: the `wizard.alert.dismiss` label it added is required, like every other label, so a full label pack typed as `WizardLabels` or `BookingLabels` must add it. Partial overrides (`BookingLabelsInput`, the provider's `labels`, `mergeLabels`) are unaffected.
