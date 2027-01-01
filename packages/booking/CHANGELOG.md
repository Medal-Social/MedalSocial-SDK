# @medalsocial/booking

## 0.21.0

### Minor Changes

- [#396](https://github.com/Medal-Social/MedalSocial-SDK/pull/396) [`bac931a`](https://github.com/Medal-Social/MedalSocial-SDK/commit/bac931af1bc50c3ce8081a1bde88552af9edfcf7) Thanks [@alioftech](https://github.com/alioftech)! - `consent.marketing` takes `translations`, the marketing sentence on pages in another language, each with a version of its own. The wizard shows the sentence for `config.locale`, tells `POST <api>/create` which version it showed, and that wording is the one filed. A site without `translations` works as before.
  
  The built-in text for a booking that got no answer (`wizard.unanswered`) says to call first, and mentions email only for those who gave an address.

## 0.20.0

### Minor Changes

- [#391](https://github.com/Medal-Social/MedalSocial-SDK/pull/391) [`95dbbce`](https://github.com/Medal-Social/MedalSocial-SDK/commit/95dbbce8ff9caa7adbcda850f929725d55262b85) Thanks [@alioftech](https://github.com/alioftech)! - `BookingWizard` takes `confirmationExtra`, a function that draws the site's own content on the confirmation (a link to an app, for example). It gets the address the visit was booked with, or `null` when none was given or the page was refreshed: the browser never keeps it.
  
  Needs `@medalsocial/meda` ^3.24.0 (the `Confirmation` screen's `afterActions`).

## 0.19.1

### Patch Changes

- [#387](https://github.com/Medal-Social/MedalSocial-SDK/pull/387) [`66d4c2c`](https://github.com/Medal-Social/MedalSocial-SDK/commit/66d4c2c841c36693d4889c8b99185746c9f3c0ca) Thanks [@alioftech](https://github.com/alioftech)! - The notice that an unanswered booking may have gone through is brought into view when it appears. After a reload on a phone it stood above the visible part of the page.

## 0.19.0

### Minor Changes

- [#382](https://github.com/Medal-Social/MedalSocial-SDK/pull/382) [`a90b1e0`](https://github.com/Medal-Social/MedalSocial-SDK/commit/a90b1e0eba29bfc928acc20d1571ed265ae0266f) Thanks [@alioftech](https://github.com/alioftech)! - Hardening for the Vipps login, shared devices and busy sites.
  
  - **Vipps login**: `portal.login.vipps.exchange` takes `browser_binding`, the value the login started with, so Medal can hold the grant to the browser that started it. `@medalsocial/booking` sends it. A site on the SDK alone should pass it, and start a new login when its cookie is missing.
  - **Stored bookings**: the wizard's stored attempt, draft and «book again» name are marked with the account they belong to: the new `BookingGuardian.account`, made from the profile's id, so a new address or phone changes nothing. Another account in the same tab no longer sees or re-sends them; a guest who logs in as the address they booked with still has their confirmation, and logging out or deleting the account in the portal clears them. An unanswered booking whose session ran out waits for the login again instead of being re-sent; where login is optional, the visitor is told it may have gone through (new label `wizard.unanswered`, `restore.unanswered` in `useBooking`). New core export `accountMarker`; `rememberPending`, `rememberConfirmed`, `stashRebookWho` and `takeRebookWho` take an optional account.
  - **Rate limits**: a site without its own `rateLimit` now gets a limit per visitor and minute on login, create, manage and calendar links (`DEFAULT_RATE_LIMITS`). It works by itself on Cloudflare Workers; anywhere else pass the new `clientIp` option, or a warning at start says there is no limit. `rateLimit: false` turns it off. A site's own `rateLimit` is now also asked with the scopes `portal/login/start`, `portal/vipps/start` and `portal/vipps/return`, and for the login action (`portal/login/verify`) and the manage page (`booking/manage`).
  - **A refused retry**: a booking retry refused with 429 is no longer read as «not booked»; the attempt is kept and can be sent again.
  - **E-mail**: an address longer than the 320 characters Medal stores is refused before its shape is checked.

- [#382](https://github.com/Medal-Social/MedalSocial-SDK/pull/382) [`a90b1e0`](https://github.com/Medal-Social/MedalSocial-SDK/commit/a90b1e0eba29bfc928acc20d1571ed265ae0266f) Thanks [@alioftech](https://github.com/alioftech)! - Customers get their e-mails in the language of the page they booked or ordered on. The booking wizard sends its `config.locale` and `Checkout` its `locale`, and the create and place-order routes pass it to Medal Social. A value that is not a language tag is left out and the booking or order goes ahead. In the SDK, `bookings.create`, `bookings.events.register` and `ordering.orders.create` take an optional `locale`. A site with its own strict place-order route needs to accept `locale` in the body.

### Patch Changes

- [#382](https://github.com/Medal-Social/MedalSocial-SDK/pull/382) [`a90b1e0`](https://github.com/Medal-Social/MedalSocial-SDK/commit/a90b1e0eba29bfc928acc20d1571ed265ae0266f) Thanks [@alioftech](https://github.com/alioftech)! - A booking window longer than a month no longer loses its first month of openings. When people booked different services together, one service's first answer could arrive just as another finished loading; the next read then skipped that month and dropped its openings, so every day in it looked full. An answer that arrives just after a time was taken no longer puts that time back.

- [#382](https://github.com/Medal-Social/MedalSocial-SDK/pull/382) [`a90b1e0`](https://github.com/Medal-Social/MedalSocial-SDK/commit/a90b1e0eba29bfc928acc20d1571ed265ae0266f) Thanks [@alioftech](https://github.com/alioftech)! - Two fixes for a browser that is shared or has two tabs open.
  
  - An account that books in a tab where another account's booking went unanswered starts a booking of its own. It no longer sends that one's nonce, page language or ad source.
  - A Vipps login that fails to start leaves the browser's binding cookie to expire, so a login already under way in another tab still completes.
- Updated dependencies [[`a90b1e0`](https://github.com/Medal-Social/MedalSocial-SDK/commit/a90b1e0eba29bfc928acc20d1571ed265ae0266f), [`a90b1e0`](https://github.com/Medal-Social/MedalSocial-SDK/commit/a90b1e0eba29bfc928acc20d1571ed265ae0266f)]:
  - @medalsocial/sdk@1.25.0

## 0.18.0

### Minor Changes

- [#367](https://github.com/Medal-Social/MedalSocial-SDK/pull/367) [`7c8e564`](https://github.com/Medal-Social/MedalSocial-SDK/commit/7c8e564f2a765c3ef0a0cb8d336181b697fe6b6d) Thanks [@alioftech](https://github.com/alioftech)! - The `details` restore skeleton now reserves the name and birth-year fields of every seat step 1 did not name (a guest child or a second grown-up; not the first grown-up or a logged-in parent's saved child), bare for a single line and in a fieldset per line for a party, so the form no longer grows when a restored draft finishes loading.
  
  - The gate script lists those seats on `data-restore-guests` (`"solo"` for the single line, otherwise the seat numbers, `"1 2"`, up to `RESTORE_GUESTS_MAX`).
  - New core exports `restoreGuestsInStorage` (also on `createRestoreGate`), the `RestoreGuests` type and `RESTORE_GUESTS_MAX` (6). `RestoreShape` takes an optional `family` (the logged-in parent's children's `personId`s) to read it.
  - Note for 0.17.0: the `wizard.alert.dismiss` label it added is required, like every other label, so a full label pack typed as `WizardLabels` or `BookingLabels` must add it. Partial overrides (`BookingLabelsInput`, the provider's `labels`, `mergeLabels`) are unaffected.

## 0.17.0

### Minor Changes

- [#362](https://github.com/Medal-Social/MedalSocial-SDK/pull/362) [`8842ba2`](https://github.com/Medal-Social/MedalSocial-SDK/commit/8842ba2db3c057fde61579a8ee02007096cd1e38) Thanks [@alioftech](https://github.com/alioftech)! - The booking wizard no longer moves the page under the visitor while things load or fail:
  
  - The restore gate (a refreshed confirmation, a replayed submission, a Vipps return) holds a skeleton of the screen it will land on instead of one header-and-four-cards shape for all of them. The inline script now marks the root `data-restoring="confirmation" | "pending" | "details" | "when"`, and the server's HTML carries one hidden skeleton per target. New core export `restoreTargetInStorage` (with the `RestoreTarget` type) names the target; `restorePendingInStorage` is unchanged for callers.
    - `confirmation` draws the confirmation (no wizard header). A submission still owed an answer is `pending`, a neutral block, because its replay can land on the confirmation or back on the wizard.
    - `details` draws the step as the site lays it out: the account gate in place of the form when `account.required` and nobody is logged in, otherwise the recap (`screens.recap`), the login row and the form. A Vipps draft with more lines than `party.maxPeople` is predicted as `when`, since `fitDraft` drops its time. Other catalogue-only changes (a lowered `maxPerBooking`, a retired extra) can still land on `when` after a `details` skeleton.
    - `when` draws the time skeleton for the restored visit's shape: one person or a party, with or without the weekend-surcharge row. The script names it on `data-restore-visit` (new core export `restoreVisitInStorage`, with the `RestoreVisit` and `RestoreShape` types), and `restoreGateScript` takes an optional `shape` (`{ maxPeople, surcharged }`) to read it.
  - The wizard's error on the «who» and service steps is drawn over the page (fixed, above the sticky summary bar) instead of being inserted above the step, so it no longer pushes the step down under the finger. It has a close button (new label `wizard.alert.dismiss`, «Lukk» / «Close», and the machine action `dismissError`). `classNames.wizard.alert` still styles the message, and the new `classNames.wizard.alertOverlay` replaces the wrapper's position and layer.
  - The time step's skeleton is handed the step's own `soonest`, `dayFullness` and `layout` and a daypart count. With `@medalsocial/meda` 3.20.0 or later it draws the «free soon» row, the days column at `md` and the week grid at `lg`; an older meda ignores the extra props.

## 0.16.0

### Minor Changes

- [#354](https://github.com/Medal-Social/MedalSocial-SDK/pull/354) [`4cb2956`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4cb2956d92c5dce130f247a36ece7908b541ebc8) Thanks [@alioftech](https://github.com/alioftech)! - Move a booking further from the manage page, behind a new opt-in switch `screens.manageMoveFurther` (off by default, so every site keeps the one-week move with the booked stylist):
  
  - **The whole booking window, a week at a time.** `loadManagePage` reads the policy's `max_advance_days` and the stylists' names into `moveFurther` (only with the switch on). `<ManageBooking moveFurther>` pages through the window with «Forrige uke» / «Neste uke», loading each week's openings and opening hours.
  - **«Hvem som helst».** Beside the booked stylist, who stays chosen first. «Anyone» asks every stylist's openings (the booked stylist keeps an hour they have), and a move to someone else sends `resourceId`. The manage route checks its shape, folds it into the idempotency key and forwards it as `new_resource_id`.
  - **Multi-service visits.** `BookingManageDto.multiServiceVisit` (from the manage summary's new `multi_service_visit`, `false` when absent). With the switch on, such a visit shows «Denne timen har flere behandlinger – ring oss, så flytter vi den.» instead of «Endre».
  
  `@medalsocial/sdk`: `ManageSummary` gains the optional `multi_service_visit` (OpenAPI and hand-written types).
  
  Needs `@medalsocial/meda` ^3.19.1 (the `ManageScreen` week, stylist-choice and multi-service props, and the `manage.week.*`, `manage.stylist.*` and `manage.multiService` labels, which the built-in nb/en packs now carry).

### Patch Changes

- [#354](https://github.com/Medal-Social/MedalSocial-SDK/pull/354) [`4cb2956`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4cb2956d92c5dce130f247a36ece7908b541ebc8) Thanks [@alioftech](https://github.com/alioftech)! - With `screens.manageMoveFurther` on, the manage page shows a week's openings as soon as they arrive. The opening hours, which tell a closed day from a full one, fill in when they come, instead of holding the times back. The README now names `@medalsocial/meda` ^3.19.1 for the switch, as the package does.
  
  The manage route now refuses a `resourceId` (400) on a site that leaves `screens.manageMoveFurther` off. Before, a hand-written request could move a booking to another stylist even though the page never offered it.

- [#354](https://github.com/Medal-Social/MedalSocial-SDK/pull/354) [`4cb2956`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4cb2956d92c5dce130f247a36ece7908b541ebc8) Thanks [@alioftech](https://github.com/alioftech)! - With `screens.manageMoveFurther` on, an openings answer for a week or stylist choice the visitor has already left no longer shows as the answer to the new one, when its body arrives after the next load began.
- Updated dependencies [[`4cb2956`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4cb2956d92c5dce130f247a36ece7908b541ebc8)]:
  - @medalsocial/sdk@1.24.0

## 0.15.0

### Minor Changes

- [#347](https://github.com/Medal-Social/MedalSocial-SDK/pull/347) [`b3be254`](https://github.com/Medal-Social/MedalSocial-SDK/commit/b3be254961f4758998f4211285a4fdd112e81928) Thanks [@alioftech](https://github.com/alioftech)! - A visitor with a foreign mobile can book. Under the strict Norwegian phone rule, `looksValid` also accepts a number written with its own country code (`+46 70 123 45 67` or `0046 70 123 45 67`: a leading `+` or `00`, a country code other than 47, 7–15 digits that do not start with 0), and `nationalDigits` returns it as `+46701234567`, one spelling for both forms so the contact still deduplicates. Norwegian numbers behave as before: eight digits, a pasted `+47`/`0047` stripped, a bare leading `47` kept. The portal's phone field accepts the same numbers. `details.phone.error` and the portal's default `invalidPhone` no longer claim a digit is missing; they say a foreign number starts with `+` and the country code.

### Patch Changes

- [#347](https://github.com/Medal-Social/MedalSocial-SDK/pull/347) [`b3be254`](https://github.com/Medal-Social/MedalSocial-SDK/commit/b3be254961f4758998f4211285a4fdd112e81928) Thanks [@alioftech](https://github.com/alioftech)! - The optional `@medalsocial/meda` peer now asks for `^3.18.0` (was `^3.17.0`), raised by the weekly dependency update. Nothing in the booking screens needs 3.18 yet; update meda alongside booking to avoid a peer warning.

## 0.14.0

### Minor Changes

- [#336](https://github.com/Medal-Social/MedalSocial-SDK/pull/336) [`569d858`](https://github.com/Medal-Social/MedalSocial-SDK/commit/569d858e02f2f47a50b8cfaff95fc0ab4cb9e23a) Thanks [@alioftech](https://github.com/alioftech)! - The wizard can say which ad a booking came from without a click id. Pass `adSource`, a function that answers `{ network: 'google' | 'meta', campaign? }` or `null`, read by the site off its own landing link (`utm_source` and `utm_campaign` of a paid link). The wizard reads no URL, cookie or storage for it, so it needs no marketing consent and can be answered for every visitor. `POST <api>/create` forwards it to Medal Social as `ad_source`, which counts the booking for that network. A campaign name of another shape is left out and the booking goes ahead. `/core` exports `adSourceOf` and the `BookingAdSource` type. Needs `@medalsocial/sdk` with `ad_source` on `CreateBookingInput`.

### Patch Changes

- Updated dependencies [[`569d858`](https://github.com/Medal-Social/MedalSocial-SDK/commit/569d858e02f2f47a50b8cfaff95fc0ab4cb9e23a)]:
  - @medalsocial/sdk@1.23.0

## 0.13.0

### Minor Changes

- [#332](https://github.com/Medal-Social/MedalSocial-SDK/pull/332) [`9b66ff7`](https://github.com/Medal-Social/MedalSocial-SDK/commit/9b66ff7b7b313a29440a74ed6b680f29b3bdc8a9) Thanks [@alioftech](https://github.com/alioftech)! - The wizard can send the Google Ads click a visitor arrived with. Pass `adClick`, a function that answers `{ gclid?, gbraid?, wbraid? }` or `null`: it is asked when the booking is sent, and `POST <api>/create` forwards the answer to Medal Social as `ad_click`. The wizard reads no URL or cookie for it and does not know what the visitor agreed to, so answer `null` until they have accepted marketing. The function is asked each time a booking is built, and `null` means that booking carries no click. A submission whose answer is outstanding is kept in `sessionStorage` with its click (this tab, at most an hour) and sent again exactly as stored, without asking again, because Medal Social refuses the same booking with another body. An id that is not letters, digits, `-` and `_` (max 512) is left out and the booking goes ahead. `/core` exports `adClickOf` and the `BookingAdClick` type. Needs `@medalsocial/sdk` with `ad_click` on `CreateBookingInput`.

### Patch Changes

- Updated dependencies [[`9b66ff7`](https://github.com/Medal-Social/MedalSocial-SDK/commit/9b66ff7b7b313a29440a74ed6b680f29b3bdc8a9)]:
  - @medalsocial/sdk@1.22.0

## 0.12.0

### Minor Changes

- [#326](https://github.com/Medal-Social/MedalSocial-SDK/pull/326) [`b38afd4`](https://github.com/Medal-Social/MedalSocial-SDK/commit/b38afd4f5e745a00a471cb742cc9a39a0fa09d22) Thanks [@alioftech](https://github.com/alioftech)! - The details step says which fields must be filled in. The built-in `nb` and `en` packs carry meda 3.17's four form labels: `details.required` («(må fylles ut)» / «(required)») and `details.optional` («(valgfritt)» / «(optional)») are drawn after each field's label and are part of its accessible name, `details.terms.error` is shown under an unticked terms box when submit is pressed, and `details.error.nameRequired` is the message for a blank required name. A site whose own labels already end in «(valgfritt)» should drop that from the label, or set `details.optional` to an empty string. Needs `@medalsocial/meda` 3.17; peer range `^3.17.0`.

### Patch Changes

- Updated dependencies [[`b38afd4`](https://github.com/Medal-Social/MedalSocial-SDK/commit/b38afd4f5e745a00a471cb742cc9a39a0fa09d22)]:
  - @medalsocial/sdk@1.21.0

## 0.11.0

### Minor Changes

- [#316](https://github.com/Medal-Social/MedalSocial-SDK/pull/316) [`fdb4629`](https://github.com/Medal-Social/MedalSocial-SDK/commit/fdb46299562d1d03c07e8f36b1623b9b41d6c5a1) Thanks [@alioftech](https://github.com/alioftech)! - Reserve with Google referral. Google appends `rwg_token` to its Book link; the wizard now keeps it for the tab (`sessionStorage` key `medal:booking:rwg`, 30 days, no cookie) and sends it with the booking as `googleReferral`, and `POST <api>/create` forwards it to Medal Social as `google_referral: { rwg_token, captured_at }` so the conversion is reported server-side. The referral is outside the idempotency key and is part of the stored submission, so a resend carries the same body; a malformed one is dropped and the booking goes ahead. `@medalsocial/booking/core` exports `captureGoogleReferral`, `readGoogleReferral` and `GoogleReferral`. `@medalsocial/sdk`: `CreateBookingInput.google_referral` and the `BookingGoogleReferralInput` type (also in the OpenAPI document). A site needs no change beyond the upgrade.

- [#316](https://github.com/Medal-Social/MedalSocial-SDK/pull/316) [`fdb4629`](https://github.com/Medal-Social/MedalSocial-SDK/commit/fdb46299562d1d03c07e8f36b1623b9b41d6c5a1) Thanks [@alioftech](https://github.com/alioftech)! - Wizard accessibility, history and a one-person flow. All new behaviour is opt-in except the history entries, which only change what the browser's back button does inside the wizard.
  
  - **Browser back walks the steps.** The wizard pushes one history entry per step the visitor moves forward to (`history.pushState`, URL unchanged, the step under `medalBookingStep` in `history.state` beside the router's own fields) and answers `popstate` by going to that step when the machine allows it — answers kept. The arrival entry is tagged with the opening step, so back from there leaves the page; going back inside the wizard walks history back instead of adding entries; the booked screen walks history back to the arrival entry so back never reopens a sent form (and forward into the old form comes straight back). Marks carry a per-mount visit id: a page that opens on a marked entry (reload, back-button return) takes it over, another visit's entries are passed through, and an entry the wizard cannot show is never a dead press. Deep links (`?tjeneste=`, `?frisor=`, `?kategori=`) are untouched.
  - **`party.skipWhoStep`** (default `false`, needs `party.maxPeople: 1`): no «who» step. A guest starts on the service step seated as one grown-up (a `?hvem=barn` link still seats a child), a logged-in parent with nobody saved as themselves whatever the link says, and «book another» starts the same way; the header/crumbs count three steps, and the desktop panel drops its «who» row. A logged-in parent with saved people is still asked.
  - **`?kategori=`** now scrolls the service list to the linked group the first time the service step shows, on arrival or after «who» (once, and not for the first group).
  - **Singular/plural counts:** optional labels `who.party.count.one` / `.other`, `who.party.adultCount.one` / `.other` (the «who» steppers) and `people.children.one` (summary and panel). Without them the plain keys read for every number, as before.
  - **`priceFormat`** (default `'unit'`, «699 kr»): `'dash'` writes NOK prices as «699,-» / «1 860,-» everywhere the package writes a price. Other currencies are unaffected.

### Patch Changes

- [#316](https://github.com/Medal-Social/MedalSocial-SDK/pull/316) [`fdb4629`](https://github.com/Medal-Social/MedalSocial-SDK/commit/fdb46299562d1d03c07e8f36b1623b9b41d6c5a1) Thanks [@alioftech](https://github.com/alioftech)! - A stored Reserve with Google referral dated more than five minutes ahead of the clock (the clock was corrected backward after capture) is no longer read, so it cannot outlive Google's 30-day window. The same token on the landing URL is captured again at the current time.
- Updated dependencies [[`fdb4629`](https://github.com/Medal-Social/MedalSocial-SDK/commit/fdb46299562d1d03c07e8f36b1623b9b41d6c5a1)]:
  - @medalsocial/sdk@1.20.0

## 0.10.0

### Minor Changes

- [#303](https://github.com/Medal-Social/MedalSocial-SDK/pull/303) [`5433e67`](https://github.com/Medal-Social/MedalSocial-SDK/commit/5433e67610933b4ff7efc91563acbba25bb217f5) Thanks [@alioftech](https://github.com/alioftech)! - `details.emailRequired` (default `false`): a site whose confirmation and reminder go out by e-mail only can make the address required. The details step passes meda's `emailRequired` to `DetailsScreen` (the field is `required` and a blank address is refused on submit with the new `details.email.required` label, nb + en in the built-in packs), the wizard's `canAdvance` holds the details step without a valid address (`canAdvance` / `canGoToStep` take an optional `StepRules` argument; `createWizard` binds the rule from the config), and `POST <api>/create` answers 400 `invalidInput` (`contact.email is required`) without one. Needs `@medalsocial/meda` with `DetailsScreen`'s `emailRequired`.

- [#303](https://github.com/Medal-Social/MedalSocial-SDK/pull/303) [`5433e67`](https://github.com/Medal-Social/MedalSocial-SDK/commit/5433e67610933b4ff7efc91563acbba25bb217f5) Thanks [@alioftech](https://github.com/alioftech)! - «Endre e-post» on Min side. `<PortalDashboard emailChange>` adds an «E-post» row to the profile that changes the customer's own address in two steps: the new address, then the six-digit code Medal mails to it. The catch-all handler gains `POST <portalApi>/email/start` and `POST <portalApi>/email/verify`, which proxy Medal's `/api/v1/portal/me/email/{start,verify}` with the session cookie; verify swaps the cookie for the replacement session Medal mints (the old one is revoked) and never returns a token to the browser. Refusals (`unchanged`, `too_many_codes` at start; `code_invalid`, `email_taken` at verify) answer 422 and keep the customer logged in. Start answers «sent» even for a taken or undeliverable address, so the code step always offers resend after a delay, «no code?» help and a way back to edit the address. When Vipps was linked, the success says it was disconnected and offers «Koble til Vipps på nytt». New exports: `PortalEmailChange` (`/react`), `PortalEmailChangeRefusedError`, `PortalEmailChangeUnavailableError`, `EMAIL_CHANGE_REFUSALS`, `EmailChangeRefusal` (`/next`), and nb + en `emailChange.*` labels.

### Patch Changes

- Updated dependencies [[`5433e67`](https://github.com/Medal-Social/MedalSocial-SDK/commit/5433e67610933b4ff7efc91563acbba25bb217f5), [`5433e67`](https://github.com/Medal-Social/MedalSocial-SDK/commit/5433e67610933b4ff7efc91563acbba25bb217f5), [`5433e67`](https://github.com/Medal-Social/MedalSocial-SDK/commit/5433e67610933b4ff7efc91563acbba25bb217f5), [`5433e67`](https://github.com/Medal-Social/MedalSocial-SDK/commit/5433e67610933b4ff7efc91563acbba25bb217f5), [`5433e67`](https://github.com/Medal-Social/MedalSocial-SDK/commit/5433e67610933b4ff7efc91563acbba25bb217f5)]:
  - @medalsocial/sdk@1.19.0

## 0.9.0

### Minor Changes

- [#272](https://github.com/Medal-Social/MedalSocial-SDK/pull/272) [`dbc136f`](https://github.com/Medal-Social/MedalSocial-SDK/commit/dbc136f43b9e3deb287d623c8ec02045e9719b27) Thanks [@alioftech](https://github.com/alioftech)! - Config `screens.disabledNext` (default `false`): on the multi-select service step (`party.maxServicesPerPerson` > 1), «Neste» is drawn disabled (meda's `selection.disableUntilReady`) until every seated person has a service, instead of staying pressable and doing nothing. Needs `@medalsocial/meda` 3.15; peer range `^3.15.0`.

- [#272](https://github.com/Medal-Social/MedalSocial-SDK/pull/272) [`dbc136f`](https://github.com/Medal-Social/MedalSocial-SDK/commit/dbc136f43b9e3deb287d623c8ec02045e9719b27) Thanks [@alioftech](https://github.com/alioftech)! - Several guest grown-ups are told apart. Once two or more seats share the generic `people.adult` word («Voksen»), the service step's tabs and «who cuts whom» call them «Person 1», «Person 2», … from the new `wizard.party.adult` label (`Person {n}` in both built-in packs, numbered among those grown-ups only). A lone grown-up, «Meg selv» and the children keep their names.
  
  A site that sets its own `people.adult` keeps that word on every seat until it opts in by setting `wizard.party.adult` too. This works through `mergeLabels` and through the components' `labels` props. The key is optional, so an older pack still type-checks. Also adds a wizard test for the `service.bar` class slot on the multi-select step's sticky bar.

### Patch Changes

- [#272](https://github.com/Medal-Social/MedalSocial-SDK/pull/272) [`dbc136f`](https://github.com/Medal-Social/MedalSocial-SDK/commit/dbc136f43b9e3deb287d623c8ec02045e9719b27) Thanks [@alioftech](https://github.com/alioftech)! - A site's own word for a grown-up now survives in two more setups. A component's `people.adult` under a provider given a whole built-in pack (`labels={mergeLabels('nb')}`) is no longer replaced by «Person {n}»: the built-in numbered word in an earlier layer is not an opt-in. A numbered word the site chose itself (for example `'Gjest {n}'` in `config.labels`) is now kept when a provider or component renames the grown-up.

- [#272](https://github.com/Medal-Social/MedalSocial-SDK/pull/272) [`dbc136f`](https://github.com/Medal-Social/MedalSocial-SDK/commit/dbc136f43b9e3deb287d623c8ec02045e9719b27) Thanks [@alioftech](https://github.com/alioftech)! - Nested providers keep an inner provider's word for a grown-up: `<BookingProvider labels={mergeLabels('nb')}>` around `<BookingProvider labels={{ 'people.adult': 'Gjest' }}>` no longer numbers several guest grown-ups «Person 1», «Person 2». The adult-word check now runs where a provider merges its parent's words, before they are flattened into one layer.
- Updated dependencies [[`dbc136f`](https://github.com/Medal-Social/MedalSocial-SDK/commit/dbc136f43b9e3deb287d623c8ec02045e9719b27)]:
  - @medalsocial/sdk@1.18.0

## 0.8.1

### Patch Changes

- [#257](https://github.com/Medal-Social/MedalSocial-SDK/pull/257) [`61c9002`](https://github.com/Medal-Social/MedalSocial-SDK/commit/61c90024956d878bd7c4d32d16c08aaabc0e1910) Thanks [@alioftech](https://github.com/alioftech)! - «Prøv igjen» asks a stylist's opening hours again even when they had finished loading the same day, instead of republishing the cached hours. A partly read stylist still resumes at the unread tail.
- Updated dependencies [[`61c9002`](https://github.com/Medal-Social/MedalSocial-SDK/commit/61c90024956d878bd7c4d32d16c08aaabc0e1910), [`61c9002`](https://github.com/Medal-Social/MedalSocial-SDK/commit/61c90024956d878bd7c4d32d16c08aaabc0e1910), [`61c9002`](https://github.com/Medal-Social/MedalSocial-SDK/commit/61c90024956d878bd7c4d32d16c08aaabc0e1910)]:
  - @medalsocial/sdk@1.17.0

## 0.8.0

### Minor Changes

- [#244](https://github.com/Medal-Social/MedalSocial-SDK/pull/244) [`13b838e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/13b838e525b296bc4efc1e61a63c1c9f3234a49f) Thanks [@adaadev](https://github.com/adaadev)! - Expose the workspace's public booking horizon and add `window.followPolicy` to let booking pages follow the saved setting. Policy-aware pages include the boundary date, isolate seeds by horizon, and fail closed when the setting cannot be read. Static window configurations remain compatible.

### Patch Changes

- [#244](https://github.com/Medal-Social/MedalSocial-SDK/pull/244) [`13b838e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/13b838e525b296bc4efc1e61a63c1c9f3234a49f) Thanks [@adaadev](https://github.com/adaadev)! - Recheck the saved horizon before cached booking reads, retire stale policy entries, and keep normalized upstream requests within the bounded read limit.

- [#244](https://github.com/Medal-Social/MedalSocial-SDK/pull/244) [`13b838e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/13b838e525b296bc4efc1e61a63c1c9f3234a49f) Thanks [@adaadev](https://github.com/adaadev)! - README: a site's stylesheet needs `@source` for the package's `dist/react`. Tailwind does not scan `node_modules`, so without it the classes only this package uses (the desktop panel's column grid) are never generated.

- [#244](https://github.com/Medal-Social/MedalSocial-SDK/pull/244) [`13b838e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/13b838e525b296bc4efc1e61a63c1c9f3234a49f) Thanks [@adaadev](https://github.com/adaadev)! - Stable `data-testid` attributes on the wizard steps and key controls (`BOOKING_TEST_IDS`) for synthetic monitoring and promote gates: step containers, each service / stylist / day / slot option, and the slots error and empty states. No visual or behaviour change.
- Updated dependencies [[`13b838e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/13b838e525b296bc4efc1e61a63c1c9f3234a49f)]:
  - @medalsocial/sdk@1.16.0

## 0.7.0

### Minor Changes

- [#234](https://github.com/Medal-Social/MedalSocial-SDK/pull/234) [`08a265e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/08a265e689aaa5766b03d45afe5b4c83a36c1b3a) Thanks [@adaadev](https://github.com/adaadev)! - «Add to calendar» works on phones. The confirmation no longer links a `data:` file (which iPhones saved to Files, in-app browsers blocked and Android's Google Calendar cannot open): a new route `<api>/calendar/<tokens>` serves the visit as `text/calendar` in place, built entirely on the server (Medal by the bookings' manage tokens, the new `ics.*` labels, `contact.address`), and the link is chosen per device — the file on Apple devices and desktops with Google Calendar beside it, Google Calendar on Android with the file beside it. A confirmation saved before this keeps the `data:` file. Needs `@medalsocial/meda` 3.12 (`calendarAlt`, `calendarNewTab`); peer range `^3.12.0`.

- [#234](https://github.com/Medal-Social/MedalSocial-SDK/pull/234) [`08a265e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/08a265e689aaa5766b03d45afe5b4c83a36c1b3a) Thanks [@adaadev](https://github.com/adaadev)! - A second grown-up stays in the booking under a family. With `screens.adultStepper`, a logged-in parent's step 1 draws «Voksne» as the same stepper a guest's does (meda 3.13, new `who.family.adults` label in the built-in packs), with «Meg selv» as its first seat. `isGuestSeat` no longer claims `adult:2` and up, so a guest who picks two grown-ups and then logs in keeps both, a switch to another account keeps them, and a resumed draft seats its grown-ups as «Meg selv» and `adult:2` rather than as children. A calendar event whose end Medal could not give is written without `DTEND`, an instant, instead of a zero-length event (RFC 5545 wants DTEND after DTSTART). Needs `@medalsocial/meda` 3.13; peer range `^3.13.0`.

- [#234](https://github.com/Medal-Social/MedalSocial-SDK/pull/234) [`08a265e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/08a265e689aaa5766b03d45afe5b4c83a36c1b3a) Thanks [@adaadev](https://github.com/adaadev)! - The redesign's remaining screens, each behind a `config.screens` switch (all off by default): `adultStepper` (grown-ups as a number beside the children, so two grown-ups book together), `compactHeader` (one line of crumbs carrying the answers, no title over the question), `serviceSearch` (a search field on a grown-up's list), `bookedHero` (the confirmation with a large day leaf, calendar and directions buttons and until when a change is free) and `desktopPanel` (a sticky «your appointment» panel beside the step from `lg` up). New config: `contact.mapsUrl` and `policy.freeChangeHours`. Fixes a restored guest party coming back with every person after the first as a child. Needs `@medalsocial/meda` 3.11.

## 0.6.0

### Minor Changes

- [#228](https://github.com/Medal-Social/MedalSocial-SDK/pull/228) [`f35636a`](https://github.com/Medal-Social/MedalSocial-SDK/commit/f35636acb4e3cbe7f8d5c453e2fe4ba82ec3421c) Thanks [@adaadev](https://github.com/adaadev)! - `party.guestStartEmpty`: with `screens.guestParty`, a guest's step 1 starts with nobody instead of one child, and the child stepper goes down to 0, so a grown-up booking only for themselves is one tap. «Next» waits for an answer. Off by default. The meda peer range is now `^3.10.0`.

## 0.5.0

### Minor Changes

- [#222](https://github.com/Medal-Social/MedalSocial-SDK/pull/222) [`685a4fb`](https://github.com/Medal-Social/MedalSocial-SDK/commit/685a4fb45914f3d8ce9a02c6092faa98b7455d7b) Thanks [@adaadev](https://github.com/adaadev)! - Config `screens.seatStylists` (default `false`): when a family is seen at once, each person can ask for their own stylist («who cuts whom»), and the search seats everyone else with whoever is free at that minute. New `WizardState.seatResourceIds` and `pickSeatResource` action, kept in drafts and dropped when the basket changes. `findPartySlots` takes per-seat preferences. Built-in nb/en `stylist.party.seat*` words.
  
  Requires `@medalsocial/meda` ^3.9.0.

### Patch Changes

- [#222](https://github.com/Medal-Social/MedalSocial-SDK/pull/222) [`685a4fb`](https://github.com/Medal-Social/MedalSocial-SDK/commit/685a4fb45914f3d8ce9a02c6092faa98b7455d7b) Thanks [@adaadev](https://github.com/adaadev)! - A person who replaces someone on step 1 no longer inherits that person's «who cuts whom» stylist. A choice only moves to a new seat key when a login renames the same person.

- [#222](https://github.com/Medal-Social/MedalSocial-SDK/pull/222) [`685a4fb`](https://github.com/Medal-Social/MedalSocial-SDK/commit/685a4fb45914f3d8ce9a02c6092faa98b7455d7b) Thanks [@adaadev](https://github.com/adaadev)! - The stylist step's «who cuts whom» seats are passed only while the party is seen at once. One after another is one stylist for the whole visit, so the wizard no longer depends on the screen hiding them.

## 0.4.1

### Patch Changes

- [#214](https://github.com/Medal-Social/MedalSocial-SDK/pull/214) [`6afacff`](https://github.com/Medal-Social/MedalSocial-SDK/commit/6afacffc461213b95a02951f15638d3d42c1975e) Thanks [@alioftech](https://github.com/alioftech)! - Outage-hardening follow-ups: every failed visit in a party's batch reaches `onEvent` as its own `read_error` (the controller's `readError` is now `readErrors`, a short queue). An overnight «Prøv igjen» shows the stylists loading until the new window answers. Portal refusals are logged with their `reason` code.

- [#214](https://github.com/Medal-Social/MedalSocial-SDK/pull/214) [`6afacff`](https://github.com/Medal-Social/MedalSocial-SDK/commit/6afacffc461213b95a02951f15638d3d42c1975e) Thanks [@alioftech](https://github.com/alioftech)! - Outage hardening after a production incident where the DST hour pushed the widest booking window past the routes' 62 × 24 h range guard, so every unseeded service answered 400 between 00:00 and 01:00 for eight weeks of nights.
  
  - The read routes admit the widest window a valid config can build, DST hour included. One module (`core/range.ts`, exporting `MAX_RANGE_DAYS` and `MAX_RANGE_MS`) owns the bound for the config schema, `parseRange` and the catalogue cache horizon.
  - «Prøv igjen» re-reads the openings, the stylists and the hours, seeded ones included. If the business day has moved on, it starts a fresh window from now. A party keeps the visits that answered and asks only for the ones that failed.
  - Medal's `in_past`, `outside_horizon` and `off_grid` refusals take the slot-taken path (fresh openings, back to the time step) rather than an endless «Prøv en gang til».
  - Every answer ≥ 400 is logged through the site's logger with the route (a fixed label for malformed or unmatched paths), method, status and error code. The message is never logged, and neither are the rate limiter's own 429s. `onEvent` gains `{ type: 'read_error', endpoint, status }`, once per failure.
  - Catalogue and calendar reads give up after 4 s per attempt and 8 s in total, instead of the SDK's 30 s × 3 with an uncapped `Retry-After`. The deadline aborts the SDK call itself, so nothing more is sent upstream.
  - A booking that happened is never answered as a failure because a cache could not be expired.
  - A pending booking resumes on browsers without `AbortSignal.timeout` (Safari < 16).

- [#214](https://github.com/Medal-Social/MedalSocial-SDK/pull/214) [`6afacff`](https://github.com/Medal-Social/MedalSocial-SDK/commit/6afacffc461213b95a02951f15638d3d42c1975e) Thanks [@alioftech](https://github.com/alioftech)! - `isSlotTaken` reads Medal's «pick another time» refusals defensively: any 409 (not only code `CONFLICT`), `details.reason` in any case, and the message prefix when there is no reason. A change of spelling on the engine side now degrades to fresh openings, never to a retry loop.
- Updated dependencies [[`6afacff`](https://github.com/Medal-Social/MedalSocial-SDK/commit/6afacffc461213b95a02951f15638d3d42c1975e)]:
  - @medalsocial/sdk@1.15.0

## 0.4.0

### Minor Changes

- [#212](https://github.com/Medal-Social/MedalSocial-SDK/pull/212) [`7504690`](https://github.com/Medal-Social/MedalSocial-SDK/commit/75046906f272e3e0c74d97801cc06d9825020c74) Thanks [@adaadev](https://github.com/adaadev)! - Config `screens.wideLayouts` (default `false`): the stylist step keeps its row of faces at every width, with the chosen stylist's bio under it, and the time step uses the adaptive layout. On an iPad the days sit beside the times; on a desktop the whole week is a grid of times. Built-in nb/en words for `time.week.none` and `time.week.more`.
  
  Requires `@medalsocial/meda` ^3.8.0.

- [#212](https://github.com/Medal-Social/MedalSocial-SDK/pull/212) [`7504690`](https://github.com/Medal-Social/MedalSocial-SDK/commit/75046906f272e3e0c74d97801cc06d9825020c74) Thanks [@adaadev](https://github.com/adaadev)! - Config `party.adultTogether` (default `false`): a party with a grown-up in it starts «Samtidig», side by side, and goes back to «Rett etter hverandre» when the grown-up leaves it. It stops deciding once the parent picks a mode or a party slot, and a party with a named stylist stays one after another, including a stylist a link names after the party is seated («Første ledige» gives «Samtidig» back). A restored draft keeps a mode the parent picked; one the default picked stays the default's. New optional `WizardState.partyModeChosen` and `WizardDraft.partyModeChosen`.

## 0.3.1

### Patch Changes

- [#204](https://github.com/Medal-Social/MedalSocial-SDK/pull/204) [`2e9425a`](https://github.com/Medal-Social/MedalSocial-SDK/commit/2e9425a78d4ed5871f8c0b607b6afa9b668c44bc) Thanks [@adaadev](https://github.com/adaadev)! - The time step's «now» starts at the seed window (`slots.fromTs`) for the server render and the first client paint, so a deferred chunk no longer hydrates on a later clock (React [#418](https://github.com/Medal-Social/MedalSocial-SDK/issues/418)). It then follows the wall clock every minute, so a wizard left open across midnight stops calling yesterday «I dag».

## 0.3.0

### Minor Changes

- [#197](https://github.com/Medal-Social/MedalSocial-SDK/pull/197) [`4312a91`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4312a911666bf08dd68385bb5d168a43b9fa951e) Thanks [@adaadev](https://github.com/adaadev)! - Config `account.required`: booking only for a logged-in parent; `/create` answers 401 `accountRequired` without a session and forwards the portal session to Medal; the wizard's details step becomes «Fortsett med Vipps» / «Fortsett med e-post» until the parent is logged in (the e-mail then read-only, a session lost before submit shows the login again with the time kept), and the login page shows the same two buttons.
  
  Requires `@medalsocial/meda` ^3.7.0 (this release's floor; the gate itself first needs 3.6.0 for the `emailCollapsed` login, `login.continueEmail`, `details.email.lockedHelp` and the `emailButton` slot).

- [#197](https://github.com/Medal-Social/MedalSocial-SDK/pull/197) [`4312a91`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4312a911666bf08dd68385bb5d168a43b9fa951e) Thanks [@adaadev](https://github.com/adaadev)! - Config `screens`: opt-in screen features, every switch off by default. `recap` puts meda's `BookingRecap` above the details step (day, hours, who, stylist, total, «Endre», and a swap to another stylist free at the same minute when «first available» picked one); `soonest` and `dayFullness` turn on the time step's «Ledig snart» row and day marks; `summaryDetail` and `hideDisabledNext` give the bar a second line and a hint in place of a dead «Neste»; `firstAvailableFaces` and `stylistEdgeFade` draw «Første ledige» as the stylists' faces and fade the phone row; `guestParty` lets a guest book children and themselves together (step 1 opens with one child seated, in the server render too); `childMenuFirst` moves the grown-ups' groups below a child's age divider. New `wizard.summaryParts`, built-in nb/en words for every new key, and `screenLabels` returns every key required.
  
  Requires `@medalsocial/meda` ^3.7.0.

### Patch Changes

- [#197](https://github.com/Medal-Social/MedalSocial-SDK/pull/197) [`4312a91`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4312a911666bf08dd68385bb5d168a43b9fa951e) Thanks [@adaadev](https://github.com/adaadev)! - A login as another account never keeps the previous parent's child: only a shared person id keeps a seat (not a place, name and year match), and a saved child a family chip put on a guest line goes too. The guest chairs an account switch leaves keep their services when the parent steps back to the service step. A sent visit rebuilt after a lost session while nobody is logged in keeps saved children by id alone: the next login gets their own child back by id, anybody else a blank chair. New optional machine fields: `seatFamily.keep` and `unseatPeople.into`.

- [#200](https://github.com/Medal-Social/MedalSocial-SDK/pull/200) [`4c521ef`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4c521ef89769ec85bf83bd4fb3339e712e99a8ee) Thanks [@adaadev](https://github.com/adaadev)! - A login whose profile could not be read no longer falls back to the parent the page arrived as: the family list goes, and the name, phone and e-mail that parent's profile filled in are cleared, so the next parent never books with the previous account's details. A field the visitor filled or changed stays theirs through any later logins, even typed back to the profile's value; a field the previous profile filled is emptied when the next profile has nothing for it. The children's seats that login let go keep their ids out of sight, so a parent who then logs in with a readable profile gets their own child back (by id only); anyone else keeps a blank chair.

- [#197](https://github.com/Medal-Social/MedalSocial-SDK/pull/197) [`4312a91`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4312a911666bf08dd68385bb5d168a43b9fa951e) Thanks [@adaadev](https://github.com/adaadev)! - Picking a stylist again does not keep their previous open days after that read fails, and a retry is not marked settled while it is still in flight.
- Updated dependencies [[`4312a91`](https://github.com/Medal-Social/MedalSocial-SDK/commit/4312a911666bf08dd68385bb5d168a43b9fa951e)]:
  - @medalsocial/sdk@1.14.0

## 0.2.1

### Patch Changes

- [#189](https://github.com/Medal-Social/MedalSocial-SDK/pull/189) [`352b030`](https://github.com/Medal-Social/MedalSocial-SDK/commit/352b030d1fbae39a8fdb82bc454b967f6821ac58) Thanks [@alioftech](https://github.com/alioftech)! - A named stylist's calendar follows that stylist's open days. «First available» keeps the salon's. The seeded schedule is the salon's week and no longer answers once a stylist is chosen; the wizard refetches `/schedule` with `resource_id`.

## 0.2.0

### Minor Changes

- [#185](https://github.com/Medal-Social/MedalSocial-SDK/pull/185) [`ecf1912`](https://github.com/Medal-Social/MedalSocial-SDK/commit/ecf1912b4029c2faf3aca3e005c4b7f9183f53a1) Thanks [@alioftech](https://github.com/alioftech)! - Several services per person as one visit: the wizard machine holds a person's extra services, the site routes take `extra_service_ids` on availability, schedule and stylists and `extraServiceIds` on create, and `useBooking()` fetches, seats, submits, stashes and confirms the whole visit. New hook actions `toggleServiceFor(index, service)` and `continueFromService()` are ready for a multi-select service screen.
  
  `<BookingWizard>` draws meda 3.5's multi-select service step when `party.maxServicesPerPerson` is above `1`: each person ticks up to that many services, the step's own bar shows the visit's total, and «Neste» moves on once everyone has one. The default is `1`, the one-tap step every site has today. The meda peer is now `^3.5.0`.

### Patch Changes

- Updated dependencies [[`ecf1912`](https://github.com/Medal-Social/MedalSocial-SDK/commit/ecf1912b4029c2faf3aca3e005c4b7f9183f53a1)]:
  - @medalsocial/sdk@1.13.0

## 0.1.0

### Minor Changes

- [#174](https://github.com/Medal-Social/MedalSocial-SDK/pull/174) [`3f5475e`](https://github.com/Medal-Social/MedalSocial-SDK/commit/3f5475e6c667e9de0c625331e050cb2f8c790f3a) Thanks [@alioftech](https://github.com/alioftech)! - New package `@medalsocial/booking` (0.1.0): a complete, themeable booking product for Medal customer sites.
  
  - `@medalsocial/booking/core` — the booking wizard's state machine and rules, the business's clock, money and phone formatting, service categories, age, party seating, deep links, Medal DTO mapping, ICS export, browser stores and customer-portal helpers, all driven by one validated, client-safe `BookingConfig` (`resolveBookingConfig`).
  - `@medalsocial/booking/react` — `<BookingWizard>` (on the headless `useBooking()`), `<ManageBooking>`, `<PortalDashboard>`, `<LoginSheet>`, `<BookingLink>` and `<BookingProvider>`, composed from `@medalsocial/meda/booking` screens; server-safe label packs in `/react/shared`. A booking page imports from `@medalsocial/booking/react/wizard` (the wizard, `useBooking()`, the provider and the login sheet, without the manage page or the portal) and its layout from `@medalsocial/booking/react/link` (`<BookingLink>`, `<BookingPendingHost>`, `useNextFree()`); the build is one module per source module with `"sideEffects": false`.
  - Labels: every key takes a `BookingLabel`, a string (one text node once filled) or an array of strings (one text node per element), so a site decides where each sentence breaks into text nodes; `fill`, `fillParts`, `labelText` and `isBookingLabel` in `/core`. The built-in packs are strings except `wizard.progress`, `wizard.slotsUnavailable.call` and `portal.greeting`; `wizard.party.sizeWord.*` spells the party size for meda's `{sizeWord}`.
  - `@medalsocial/booking/next` — `createBookingServer()`: one route handler for every booking and portal API route, page loaders, portal action functions, and cache adapters (`/next/cache/workers`, `/next/cache/next-data`, `/next/cache/memory`, `/next/cache/noop`). The stylist-photo proxy fetches only from `avatarHosts` (default `DEFAULT_AVATAR_HOSTS`) and relays only raster images; a Vipps login grant is exchanged only in the browser that started the login.
  
  Pre-1.0: a minor bump may break in 0.x; pin the exact version.
