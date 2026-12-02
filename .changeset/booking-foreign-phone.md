---
'@medalsocial/booking': minor
---

A visitor with a foreign mobile can book. Under the strict Norwegian phone rule, `looksValid` also accepts a number written with its own country code (`+46 70 123 45 67` or `0046 70 123 45 67`: a leading `+` or `00`, a country code other than 47, 7–15 digits that do not start with 0), and `nationalDigits` returns it as `+46701234567`, one spelling for both forms so the contact still deduplicates. Norwegian numbers behave as before: eight digits, a pasted `+47`/`0047` stripped, a bare leading `47` kept. The portal's phone field accepts the same numbers. `details.phone.error` and the portal's default `invalidPhone` no longer claim a digit is missing; they say a foreign number starts with `+` and the country code.
