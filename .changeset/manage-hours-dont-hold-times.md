---
"@medalsocial/booking": patch
---

With `screens.manageMoveFurther` on, the manage page shows a week's openings as soon as they arrive. The opening hours, which tell a closed day from a full one, fill in when they come, instead of holding the times back. The README now names `@medalsocial/meda` ^3.19.1 for the switch, as the package does.

The manage route now refuses a `resourceId` (400) on a site that leaves `screens.manageMoveFurther` off. Before, a hand-written request could move a booking to another stylist even though the page never offered it.
