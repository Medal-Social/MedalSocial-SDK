---
"@medalsocial/sdk": minor
"@medalsocial/booking": minor
---

Hardening for the Vipps login, shared devices and busy sites.

- **Vipps login**: `portal.login.vipps.exchange` takes `browser_binding`, the value the login started with, so Medal can hold the grant to the browser that started it. `@medalsocial/booking` sends it. A site on the SDK alone should pass it, and start a new login when its cookie is missing.
- **Stored bookings**: the wizard's stored attempt, draft and «book again» name are marked with the account they belong to: the new `BookingGuardian.account`, made from the profile's id, so a new address or phone changes nothing. Another account in the same tab no longer sees or re-sends them; a guest who logs in as the address they booked with still has their confirmation, and logging out or deleting the account in the portal clears them. An unanswered booking whose session ran out waits for the login again instead of being re-sent; where login is optional, the visitor is told it may have gone through (new label `wizard.unanswered`, `restore.unanswered` in `useBooking`). New core export `accountMarker`; `rememberPending`, `rememberConfirmed`, `stashRebookWho` and `takeRebookWho` take an optional account.
- **Rate limits**: a site without its own `rateLimit` now gets a limit per visitor and minute on login, create, manage and calendar links (`DEFAULT_RATE_LIMITS`). It works by itself on Cloudflare Workers; anywhere else pass the new `clientIp` option, or a warning at start says there is no limit. `rateLimit: false` turns it off. A site's own `rateLimit` is now also asked with the scopes `portal/login/start`, `portal/vipps/start` and `portal/vipps/return`, and for the login action (`portal/login/verify`) and the manage page (`booking/manage`).
- **A refused retry**: a booking retry refused with 429 is no longer read as «not booked»; the attempt is kept and can be sent again.
- **E-mail**: an address longer than the 320 characters Medal stores is refused before its shape is checked.
