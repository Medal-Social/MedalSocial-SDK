---
"@medalsocial/booking": minor
---

`BookingWizard` takes `renderAfterConfirmation`, a function that draws the site's own content under the confirmation (a link to an app, for example). It gets the address the visit was booked with, or `null` when none was given or the page was refreshed: the browser never keeps it.
