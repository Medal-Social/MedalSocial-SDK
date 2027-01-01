---
"@medalsocial/booking": minor
---

`consent.marketing` takes `translations`, the marketing sentence on pages in another language, each with a version of its own. The wizard shows the sentence for `config.locale`, tells `POST <api>/create` which version it showed, and that wording is the one filed. A site without `translations` works as before.

The built-in text for a booking that got no answer (`wizard.unanswered`) says to call first, and mentions email only for those who gave an address.
