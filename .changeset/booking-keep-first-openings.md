---
"@medalsocial/booking": patch
---

A booking window longer than a month no longer loses its first month of openings. When people booked different services together, one service's first answer could arrive just as another finished loading; the next read then skipped that month and dropped its openings, so every day in it looked full. An answer that arrives just after a time was taken no longer puts that time back.
