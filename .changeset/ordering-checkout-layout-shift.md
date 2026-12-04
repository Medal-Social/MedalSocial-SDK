---
"@medalsocial/ordering": patch
---

`Checkout` keeps a line under each checked field (name, phone, e-mail, allergy note, time, and the delivery floor, door code and comment) whether or not it has an error, so a refused submit or a field the server refuses fills that line instead of pushing the form and the order button down. Fields whose message wraps on a 320 px phone or in a half-width delivery column (phone, e-mail, allergy note, floor, door code, courier note) keep two lines. The order's refusal message is drawn under the order button instead of above it, so it no longer moves the button the guest just tapped.
