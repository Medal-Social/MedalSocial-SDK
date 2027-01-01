---
"@medalsocial/booking": minor
---

`BookingWizard` takes `confirmationExtra`, a function that draws the site's own content on the confirmation (a link to an app, for example). It gets the address the visit was booked with, or `null` when none was given or the page was refreshed: the browser never keeps it.

Needs `@medalsocial/meda` ^3.24.0 (the `Confirmation` screen's `afterActions`).
