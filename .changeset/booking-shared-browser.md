---
"@medalsocial/booking": patch
---

Two fixes for a browser that is shared or has two tabs open.

- An account that books in a tab where another account's booking went unanswered starts a booking of its own. It no longer sends that one's nonce, page language or ad source.
- A Vipps login that fails to start leaves the browser's binding cookie to expire, so a login already under way in another tab still completes.
