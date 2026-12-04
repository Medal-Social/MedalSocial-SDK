---
"@medalsocial/booking": minor
"@medalsocial/sdk": minor
---

Move a booking further from the manage page, behind a new opt-in switch `screens.manageMoveFurther` (off by default, so every site keeps the one-week move with the booked stylist):

- **The whole booking window, a week at a time.** `loadManagePage` reads the policy's `max_advance_days` and the stylists' names into `moveFurther` (only with the switch on). `<ManageBooking moveFurther>` pages through the window with «Forrige uke» / «Neste uke», loading each week's openings and opening hours.
- **«Hvem som helst».** Beside the booked stylist, who stays chosen first. «Anyone» asks every stylist's openings (the booked stylist keeps an hour they have), and a move to someone else sends `resourceId`. The manage route checks its shape, folds it into the idempotency key and forwards it as `new_resource_id`.
- **Multi-service visits.** `BookingManageDto.multiServiceVisit` (from the manage summary's new `multi_service_visit`, `false` when absent). With the switch on, such a visit shows «Denne timen har flere behandlinger – ring oss, så flytter vi den.» instead of «Endre».

`@medalsocial/sdk`: `ManageSummary` gains the optional `multi_service_visit` (OpenAPI and hand-written types).

Needs `@medalsocial/meda` ^3.19.1 (the `ManageScreen` week, stylist-choice and multi-service props, and the `manage.week.*`, `manage.stylist.*` and `manage.multiService` labels, which the built-in nb/en packs now carry).
