---
"@medalsocial/sdk": minor
"@medalsocial/booking": minor
"@medalsocial/ordering": minor
---

Customers get their e-mails in the language of the page they booked or ordered on. The booking wizard sends its `config.locale` and `Checkout` its `locale`, and the create and place-order routes pass it to Medal Social. A value that is not a language tag is left out and the booking or order goes ahead. In the SDK, `bookings.create`, `bookings.events.register` and `ordering.orders.create` take an optional `locale`. A site with its own strict place-order route needs to accept `locale` in the body.
