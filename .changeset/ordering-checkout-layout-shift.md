---
"@medalsocial/ordering": patch
---

`Checkout` keeps a line under each checked field (name, phone, e-mail, allergy note, time, and the delivery floor, door code and comment) whether or not it has an error, so a refused submit or a field the server refuses fills that line instead of pushing the form and the order button down. The order's refusal message is drawn under the order button instead of above it, so it no longer moves the button the guest just tapped.
