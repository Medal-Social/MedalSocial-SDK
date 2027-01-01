#!/usr/bin/env node
// The package's size budgets, measured on the BUILT output (`pnpm build` first).
//
// The same method as meda's `scripts/size-budget.mjs`: esbuild bundles a
// fixture the way a consumer's bundler would (minified, ESM, tree-shaken),
// with the peers external — zod, React, Next, lucide and meda are the
// consumer's, and the SDK appears only as erased types — and the result is
// gzipped.
//
// Raising a budget needs a written reason in the PR (as in meda's
// CONTRIBUTING.md). Both budgets below were raised from the plan's 10 KB in
// the PR that introduced them: the moved modules are 8.9 KB gzip by this same
// method in the app they came from, before any parameterisation, and P1 moves
// them without refactoring (parity first). Each budget is the measurement at
// 0.1.0 plus ~15%.

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const EXTERNAL = [
  'zod',
  '@medalsocial/*',
  'react',
  'react/*',
  'react-dom',
  'react-dom/*',
  'next',
  'next/*',
  'lucide-react',
  'server-only',
];

/**
 * The build is one module per source module, and `/react`'s modules import
 * `/core`'s under dist/core/. «Own code» leaves those out, because `/core`'s
 * budgets above already gate them; the page budgets below count both.
 */
/** @type {import('esbuild').Plugin} */
const OWN_CODE = {
  name: 'react-own-code',
  setup(build) {
    build.onResolve({ filter: /^\.\.?\// }, (args) => {
      if (!args.importer.startsWith(join(dist, 'react'))) return undefined;
      const target = resolve(args.resolveDir, args.path);
      return target.startsWith(join(dist, 'core')) ? { path: target, external: true } : undefined;
    });
  },
};

/**
 * What a booking page's browser bundle takes from the `/react` barrel, when
 * the consumer's bundler tree-shakes inside it (esbuild does).
 */
const WIZARD_PAGE = `export {
  BookingWizard, BookingProvider, BookingLink, BookingPendingHost, useNextFree,
} from './dist/react/index.mjs';`;

/**
 * The booking page on its own entries, every export kept: the wizard, and
 * the layout's `/react/link` (booking links, the pending host), which renders
 * on the booking page too.
 */
const WIZARD_ENTRY = `export * from './dist/react/wizard/index.mjs';
export * from './dist/react/link/index.mjs';`;

const BUDGETS = [
  {
    // Everything `/core` exports, config resolution (zod schema) included.
    // Raised 16 → 16.5 KB for `screens.seatStylists`: the per-seat search
    // option and the wishes carried through a login's re-key. Measured 16.16 KB.
    name: '@medalsocial/booking/core — whole entry',
    contents: "export * from './dist/core/index.mjs';",
    // Raised 16.5 → 17.0 KB for the redesign's opt-in wiring (grown-up seats,
    // the panel's words, compact header, booked hero, guest-party restore):
    // measured 16.52 KB.
    // Raised 17.0 → 17.2 KB for the Reserve with Google referral (`rwg_token` kept
    // for the tab and sent with the booking): measured 17.04 KB.
    // Raised 17.2 → 17.4 KB for the Google Ads click (`adClick`, checked and sent
    // with the booking): measured 17.28 KB.
    // Raised 17.4 → 17.5 KB for the ad source (`adSource`, checked and sent with
    // the booking, kept beside a released nonce): measured 17.38 KB.
    // Raised 17.5 → 17.6 KB for `screens.manageMoveFurther` and the manage
    // page's multi-service flag: measured 17.51 KB.
    // Raised 17.6 → 18.0 KB for the review round: the restore gate names a pending replay (a neutral
    // skeleton), the visit's shape for the time skeleton (`restoreVisitInStorage`,
    // one hidden skeleton per shape) and the party limit; the details skeleton
    // draws the account gate, recap and login row; the alert gets a close button. Measured 17.80 KB.
    // Raised 18.0 → 18.3 KB for the promote review: the details skeleton reserves each guest seat's name and birth-year fields (`restoreGuestsInStorage`, `data-restore-guests`, one hidden fieldset per seat in the server's copy): measured 18.07 KB.
    // Raised 18.3 → 18.7 KB for a stored visit, draft and «book again» name held to the account they belong to (`accountMarker`) and the «may be booked» flag kept beside it: measured 18.52 KB.
    // Raised 18.7 → 18.9 KB for the marketing sentence per language (`consent.marketing.translations`), and the version the page showed sent with the booking: measured 18.70 KB.
    gzipBytes: 18.9 * 1024,
  },
  {
    // What a booking page's browser bundle pulls in: the wizard and its rules.
    // Config resolution runs on the server; the page receives a resolved config.
    name: '@medalsocial/booking/core — wizard client path',
    contents: `export {
      createWizard, createClock, createMoney, createPhone, createDeepLinks, createStores,
      createRestoreGate, createPartySlots, createIcs, createAge, createDto, createPaths,
      createNextFree, firstOpeningPerResource, stylistDisplayName, initialsOf,
      vippsConfirmFrom, stripVippsReturn,
    } from './dist/core/index.mjs';`,
    gzipBytes: 12.5 * 1024,
  },
  {
    // The plan's budget, on the layer `/react` adds: the wizard, its headless
    // hook, the provider, the login sheet it offers and the booking link. The
    // label packs are NOT in it: the page resolves its pack on the server
    // (`/react/shared`) and passes it as a prop.
    // Raised 15 → 15.5 KB with the multi-select service step: «Samme som sist»
    // has to join a visit rather than replace it once a person has ticked
    // something, which measured 15.06 KB. Same raise, same reason, as the
    // wizard-entry budget below.
    // Raised 15.5 → 16 KB for `account.required` on top of the multi-select
    // step: the gate that turns «Bekreft» into Vipps / e-post (with the
    // booking it holds and the session-lost notice) and the session handling
    // in submit measured 15.78 KB with both features in.
    // Raised 16 → 16.4 KB for the #181 review round: a login as ANOTHER
    // account over a lost session unseats the previous parent's children
    // (`reseatFor`, keeping the visit and the hour), a draft written while
    // nobody is logged in keeps a saved child by id alone, `account.required`
    // puts each saved child's id back on its line whatever phone was typed,
    // and a lost session keeps the attempt's nonce. Measured 16.11 KB.
    // Raised 16.4 → 16.7 KB for the second review round on account switches over a lost session: only a person id keeps a child seated
    // for the next parent (never a place/name/year match), a guest line's
    // family chip goes with the parent too, the chairs a switch leaves keep
    // their services on a step back (`keptSeats`), and a sent visit rebuilt
    // while nobody is logged in keeps saved children by id alone until the
    // next login claims them (`awaitingIds`). Measured 16.40 KB.
    // Raised 16.7 → 17.5 KB for `config.screens` (bestill phase 2): the
    // recap above the details step with its stylist swap, the two-part
    // summary, the guest party's first seat, and the screen switches.
    // Measured 17.08 KB.
    // Raised 17.5 → 17.9 KB for the outage hardening: «Prøv igjen» re-reads
    // everything from a fresh window after midnight, a party keeps the visits
    // that answered, failed reads reach `onEvent`, and the replay works without
    // `AbortSignal.timeout`. Measured 17.68 KB.
    // Raised 17.9 → 18.4 KB for `screens.seatStylists` (who cuts whom):
    // the per-seat search option, the choice in state and drafts, and the
    // seat adapter. Measured 17.95 KB.
    name: '@medalsocial/booking/react — booking page, own code',
    contents: WIZARD_PAGE,
    plugins: [OWN_CODE],
    // Raised 18.4 → 19.6 KB for the redesign's opt-in wiring (grown-up seats,
    // the panel's words, compact header, booked hero, guest-party restore):
    // measured 19.13 KB.
    // Raised 19.6 → 20.2 KB for the calendar link chosen per device (served
    // file, Google Calendar): measured 19.70 KB.
    // Policy horizons, progressive reads and stable test-id wrappers together: 21.51 KB.
    // Raised 21.7 → 21.9 KB for the Reserve with Google referral (`rwg_token` kept
    // for the tab and sent with the booking): measured 21.78 KB.
    // Raised 21.9 → 22.8 KB for the wizard accessibility round (steps in the browser's history, `party.skipWhoStep`, the `?kategori=` landing, the steppers' singular/plural): measured 22.70 KB.
    // Raised 22.8 → 23.0 KB for the round's review fixes (history marks carry their visit, a remount takes a marked entry over, entries it cannot show pass through; «book another» keeps `skipWhoStep`): measured 22.90 KB.
    // Raised 23.0 → 23.1 KB for the history bounds (each mark records whether the visit's arrival entry has a page before it; a jump that would leave the tab re-tags the entry instead): measured 23.03 KB.
    // Raised 23.1 → 23.3 KB for the Google Ads click (`adClick`, checked and sent
    // with the booking): measured 23.19 KB.
    // Raised 23.3 → 23.4 KB for the ad source (`adSource`, checked and sent with
    // the booking, kept beside a released nonce): measured 23.22 KB.
    // Raised 23.4 → 23.9 KB for the layout-shift round: the restore gate
    // holds the skeleton of the screen it lands on (confirmation, details
    // or times) instead of one shape for all, the wizard alert sits over
    // the page, and the time skeleton gets the step's own shape props.
    // Measured 23.74 KB.
    // Raised 23.9 → 24.4 KB for the review round: the restore gate names a pending replay (a neutral
    // skeleton), the visit's shape for the time skeleton (`restoreVisitInStorage`,
    // one hidden skeleton per shape) and the party limit; the details skeleton
    // draws the account gate, recap and login row; the alert gets a close button. Measured 24.26 KB.
    // Raised 24.4 → 24.8 KB for the promote review: the details skeleton reserves each guest seat's name and birth-year fields (`restoreGuestsInStorage`, `data-restore-guests`, one hidden fieldset per seat in the server's copy): measured 24.61 KB.
    // Raised 24.8 → 25.3 KB for a stored visit, draft and «book again» name held to the account they belong to (`accountMarker`) and the notice for an unanswered visit: measured 25.03 KB.
    // Raised 25.3 → 25.5 KB to bring the notice for an unanswered visit into view: measured 25.37 KB.
    gzipBytes: 25.5 * 1024,
  },
  {
    // The same page with the `/core` code it uses. Not in the plan's table:
    // the plan's 15 KB was written for the React layer alone, and the core it
    // sits on is P1's (its client path is gated above). Measured at 0.1.0 plus
    // ~15%, so the two layers cannot grow unnoticed together either.
    // Raised 24.5 → 25.1 KB for the second #181 review round: the hook's code
    // above (it had been 24.47 KB, already at the edge, before it) plus the
    // machine's `seatFamily` `keep` and `unseatPeople` `into`. Measured 24.82 KB.
    // Raised 25.1 → 26 KB for `config.screens` (bestill phase 2): the
    // recap above the details step with its stylist swap, the two-part
    // summary, the guest party's first seat, and the screen switches.
    // Measured 25.56 KB.
    // Raised 26.0 → 26.5 KB for the outage hardening: «Prøv igjen» re-reads
    // everything from a fresh window after midnight, a party keeps the visits
    // that answered, failed reads reach `onEvent`, and the replay works without
    // `AbortSignal.timeout`. Measured 26.32 KB.
    // Raised 26.5 → 27.2 KB for `screens.seatStylists` (who cuts whom):
    // the per-seat search option, the choice in state and drafts, and the
    // seat adapter. Measured 26.76 KB.
    name: '@medalsocial/booking/react — booking page, with /core',
    contents: WIZARD_PAGE,
    // Raised 27.2 → 28.8 KB for the redesign's opt-in wiring (grown-ups stepper,
    // compact header, «Din time» panel, booked hero, guest-party restore):
    // measured 28.31 KB.
    // Raised 28.8 → 29.4 KB for the calendar link chosen per device (served
    // file, Google Calendar): measured 28.86 KB.
    // Policy horizons, progressive reads and stable test-id wrappers together: 30.74 KB.
    // Raised 30.9 → 31.0 KB for numbered guest grown-ups and `screens.disabledNext`
    // (passed to meda's `selection.disableUntilReady`): measured 30.91 KB.
    // Raised 31.0 → 31.1 KB for `details.emailRequired` (the bound step rule,
    // the shared e-mail shape and the nb/en `details.email.required` words):
    // measured 31.06 KB.
    // Raised 31.1 → 31.5 KB for the Reserve with Google referral (`rwg_token` kept
    // for the tab and sent with the booking): measured 31.32 KB.
    // Raised 31.5 → 32.4 KB for the wizard accessibility round (steps in the browser's history, `party.skipWhoStep`, the `?kategori=` landing, the steppers' singular/plural): measured 32.32 KB.
    // Raised 32.4 → 32.6 KB for the round's review fixes (history marks carry their visit, a remount takes a marked entry over, entries it cannot show pass through; «book another» keeps `skipWhoStep`): measured 32.48 KB.
    // Raised 32.6 → 32.7 KB for the history bounds (each mark records whether the visit's arrival entry has a page before it; a jump that would leave the tab re-tags the entry instead): measured 32.63 KB.
    // Raised 32.7 → 33.0 KB for the Google Ads click (`adClick`, checked and sent
    // with the booking): measured 32.89 KB.
    // Raised 33.0 → 33.2 KB for the ad source (`adSource`, checked and sent with
    // the booking, kept beside a released nonce): measured 32.99 KB.
    // Raised 33.2 → 33.9 KB for the layout-shift round: the restore gate
    // holds the skeleton of the screen it lands on (confirmation, details
    // or times) instead of one shape for all, the wizard alert sits over
    // the page, and the time skeleton gets the step's own shape props.
    // Measured 33.70 KB.
    // Raised 33.9 → 34.6 KB for the review round: the restore gate names a pending replay (a neutral
    // skeleton), the visit's shape for the time skeleton (`restoreVisitInStorage`,
    // one hidden skeleton per shape) and the party limit; the details skeleton
    // draws the account gate, recap and login row; the alert gets a close button. Measured 34.43 KB.
    // Raised 34.6 → 35.3 KB for the promote review: the details skeleton reserves each guest seat's name and birth-year fields (`restoreGuestsInStorage`, `data-restore-guests`, one hidden fieldset per seat in the server's copy): measured 35.04 KB.
    // Raised 35.3 → 36.3 KB for a stored visit, draft and «book again» name held to the account they belong to (`accountMarker`) and the notice for an unanswered visit: measured 36.01 KB.
    // Raised 36.3 → 36.5 KB for the site's own content on the confirmation (`confirmationExtra`) and the address it was booked with: measured 36.30 KB.
    gzipBytes: 36.5 * 1024,
  },
  {
    // The booking page's own entries, whole: a bundler that keeps a
    // `'use client'` entry as one unit (Turbopack does) ships all of each, so
    // this is the honest measure of the page. It must stay well under the
    // `/react` barrel below; that gap is the manage page and the portal.
    // Raised 15 → 15.5 KB for the multi-select service step (meda 3.5's
    // `ServiceScreen` `selection`): the wizard hands it the visit's lists,
    // total, refusal notice and labels — reusing the hook's derived values —
    // and hides its own bar on that step. Measured 15.13 KB.
    // Raised 15.5 → 16.1 KB for `account.required` with the multi-select step:
    // the account gate (booking summary, session-lost notice, focus on
    // re-gate) and the replay that rebuilds a refused visit — extras
    // included — under it. Measured 15.91 KB with both features in.
    // Raised 16.1 → 16.5 KB for the #181 review round, the same code as the
    // page budget above (another account's login unseats the previous
    // parent's children; the lost session keeps the nonce). Measured 16.25 KB.
    // Raised 16.5 → 16.8 KB for the second review round, the same code as the
    // page budget above. Measured 16.53 KB.
    // Raised 16.8 → 17.6 KB for `config.screens` (bestill phase 2): the
    // recap above the details step with its stylist swap, the two-part
    // summary, the guest party's first seat, and the screen switches.
    // Measured 17.23 KB.
    // Raised 17.6 → 18.0 KB for the outage hardening: «Prøv igjen» re-reads
    // everything from a fresh window after midnight, a party keeps the visits
    // that answered, failed reads reach `onEvent`, and the replay works without
    // `AbortSignal.timeout`. Measured 17.82 KB.
    // Raised 18.0 → 18.5 KB for `screens.seatStylists` (who cuts whom):
    // the per-seat search option, the choice in state and drafts, and the
    // seat adapter. Measured 18.09 KB.
    name: '@medalsocial/booking/react/wizard + /react/link — booking page, own code',
    contents: WIZARD_ENTRY,
    plugins: [OWN_CODE],
    // Raised 18.5 → 19.7 KB for the redesign's opt-in wiring (grown-ups stepper,
    // compact header, «Din time» panel, booked hero, guest-party restore):
    // measured 19.27 KB.
    // Raised 19.7 → 20.3 KB for the calendar link chosen per device (served
    // file, Google Calendar): measured 19.82 KB.
    // Policy horizons, progressive reads and stable test-id wrappers together: 21.65 KB.
    // Raised 21.8 → 21.9 KB for the adult-word check on nested providers:
    // measured 21.82 KB.
    // Raised 21.9 → 22.0 KB for the Reserve with Google referral (`rwg_token` kept
    // for the tab and sent with the booking): measured 21.90 KB.
    // Raised 22.0 → 22.9 KB for the wizard accessibility round (steps in the browser's history, `party.skipWhoStep`, the `?kategori=` landing, the steppers' singular/plural): measured 22.82 KB.
    // Raised 22.9 → 23.1 KB for the round's review fixes (history marks carry their visit, a remount takes a marked entry over, entries it cannot show pass through; «book another» keeps `skipWhoStep`): measured 23.02 KB.
    // Raised 23.1 → 23.2 KB for the history bounds (each mark records whether the visit's arrival entry has a page before it; a jump that would leave the tab re-tags the entry instead): measured 23.14 KB.
    // Raised 23.2 → 23.4 KB for the Google Ads click (`adClick`, checked and sent
    // with the booking): measured 23.32 KB.
    // Raised 23.4 → 23.5 KB for the ad source (`adSource`, checked and sent with
    // the booking, kept beside a released nonce): measured 23.35 KB.
    // Raised 23.5 → 24.0 KB for the layout-shift round: the restore gate
    // holds the skeleton of the screen it lands on (confirmation, details
    // or times) instead of one shape for all, the wizard alert sits over
    // the page, and the time skeleton gets the step's own shape props.
    // Measured 23.88 KB.
    // Raised 24.0 → 24.5 KB for the review round: the restore gate names a pending replay (a neutral
    // skeleton), the visit's shape for the time skeleton (`restoreVisitInStorage`,
    // one hidden skeleton per shape) and the party limit; the details skeleton
    // draws the account gate, recap and login row; the alert gets a close button. Measured 24.38 KB.
    // Raised 24.5 → 24.9 KB for the promote review: the details skeleton reserves each guest seat's name and birth-year fields (`restoreGuestsInStorage`, `data-restore-guests`, one hidden fieldset per seat in the server's copy): measured 24.75 KB.
    // Raised 24.9 → 25.4 KB for a stored visit, draft and «book again» name held to the account they belong to (`accountMarker`) and the notice for an unanswered visit: measured 25.16 KB.
    // Raised 25.4 → 25.6 KB for a visit of its own for the account that follows another's unanswered one: measured 25.42 KB.
    gzipBytes: 25.6 * 1024,
  },
  {
    // Raised 24.5 → 24.8 KB for the #181 review round: the hook's code above
    // plus the machine's `unseatPeople` (the previous parent's seats become
    // guest chairs with their services and the hour). Measured 24.53 KB.
    // Raised 24.8 → 25.2 KB for the second review round: the hook's code above
    // plus `seatFamily` `keep` / `unseatPeople` `into`. Measured 24.95 KB.
    // Raised 25.2 → 26.1 KB for `config.screens` (bestill phase 2): the
    // recap above the details step with its stylist swap, the two-part
    // summary, the guest party's first seat, and the screen switches.
    // Measured 26.08 KB.
    // Raised 26.1 → 26.6 KB for the outage hardening: «Prøv igjen» re-reads
    // everything from a fresh window after midnight, a party keeps the visits
    // that answered, failed reads reach `onEvent`, and the replay works without
    // `AbortSignal.timeout`. Measured 26.44 KB.
    // Raised 26.6 → 27.3 KB for `screens.seatStylists` (who cuts whom):
    // the per-seat search option, the choice in state and drafts, and the
    // seat adapter. Measured 26.88 KB.
    name: '@medalsocial/booking/react/wizard + /react/link — booking page, with /core',
    contents: WIZARD_ENTRY,
    // Raised 27.3 → 28.9 KB for the redesign's opt-in wiring (grown-ups stepper,
    // compact header, «Din time» panel, booked hero, guest-party restore):
    // measured 28.42 KB.
    // Raised 28.9 → 29.5 KB for the calendar link chosen per device (served
    // file, Google Calendar): measured 28.96 KB.
    // Policy horizons, progressive reads and stable test-id wrappers together: 30.84 KB.
    // Raised 31.0 → 31.1 KB for numbered guest grown-ups, `screens.disabledNext` and
    // the layer-aware adult-word check: measured 31.02 KB.
    // Raised 31.1 → 31.2 KB for `details.emailRequired` (the bound step rule,
    // the shared e-mail shape and the nb/en `details.email.required` words):
    // measured 31.14 KB.
    // Raised 31.2 → 31.6 KB for the Reserve with Google referral (`rwg_token` kept
    // for the tab and sent with the booking): measured 31.43 KB.
    // Raised 31.6 → 32.5 KB for the wizard accessibility round (steps in the browser's history, `party.skipWhoStep`, the `?kategori=` landing, the steppers' singular/plural): measured 32.41 KB.
    // Raised 32.5 → 32.7 KB for the round's review fixes (history marks carry their visit, a remount takes a marked entry over, entries it cannot show pass through; «book another» keeps `skipWhoStep`): measured 32.59 KB.
    // Raised 32.7 → 32.8 KB for the history bounds (each mark records whether the visit's arrival entry has a page before it; a jump that would leave the tab re-tags the entry instead): measured 32.72 KB.
    // Raised 32.8 → 33.0 KB for the Google Ads click (`adClick`, checked and sent
    // with the booking): measured 32.95 KB.
    // Raised 33.0 → 33.2 KB for the ad source (`adSource`, checked and sent with
    // the booking, kept beside a released nonce): measured 33.04 KB.
    // Raised 33.2 → 33.9 KB for the layout-shift round: the restore gate
    // holds the skeleton of the screen it lands on (confirmation, details
    // or times) instead of one shape for all, the wizard alert sits over
    // the page, and the time skeleton gets the step's own shape props.
    // Measured 33.77 KB.
    // Raised 33.9 → 34.7 KB for the review round: the restore gate names a pending replay (a neutral
    // skeleton), the visit's shape for the time skeleton (`restoreVisitInStorage`,
    // one hidden skeleton per shape) and the party limit; the details skeleton
    // draws the account gate, recap and login row; the alert gets a close button. Measured 34.52 KB.
    // Raised 34.7 → 35.4 KB for the promote review: the details skeleton reserves each guest seat's name and birth-year fields (`restoreGuestsInStorage`, `data-restore-guests`, one hidden fieldset per seat in the server's copy): measured 35.15 KB.
    // Raised 35.4 → 36.4 KB for a stored visit, draft and «book again» name held to the account they belong to (`accountMarker`) and the notice for an unanswered visit: measured 36.06 KB.
    // Raised 36.4 → 36.6 KB for the marketing sentence per language (`consent.marketing.translations`), and the version the page showed sent with the booking: measured 36.47 KB.
    gzipBytes: 36.6 * 1024,
  },
  {
    // Everything `/react` exports, manage page and portal included. Raised
    // 20 → 21 KB for several services per person (one visit): the hook's
    // visit-keyed fetching, the extras on drafts and submissions, and the
    // `wizard-error` bridge measured 20.12 KB. The booking page's own budgets
    // above were raised separately (15 → 15.5 KB with the multi-select step,
    // then again for `account.required`) — see their own comments.
    // Raised 21 → 21.3 KB for `account.required` on top of that: the account
    // gate, its labels and the login sheet's throttled notice measured
    // 21.06 KB with both features in.
    // Raised 21.3 → 21.7 KB for the #181 review round — the booking page's
    // own growth above (unseating another account's children, the id-only
    // draft line, the ids under `account.required`). Measured 21.40 KB.
    // Raised 21.7 → 22 KB for the second review round — the booking page's
    // own growth above (only an id keeps a child across an account switch,
    // switched chairs keep their services, a rebuilt visit waits for its
    // child's parent by id). Measured 21.72 KB.
    // Raised 22 → 22.9 KB for `config.screens` (bestill phase 2): the
    // recap above the details step with its stylist swap, the two-part
    // summary, the guest party's first seat, and the screen switches.
    // Measured 22.41 KB.
    // Raised 22.9 → 23.1 KB for the outage hardening: «Prøv igjen» re-reads
    // everything from a fresh window after midnight, a party keeps the visits
    // that answered, failed reads reach `onEvent`, and the replay works without
    // `AbortSignal.timeout`. Measured 22.98 KB.
    // Raised 23.1 → 23.7 KB for `screens.seatStylists` (who cuts whom):
    // the per-seat search option, the choice in state and drafts, and the
    // seat adapter. Measured 23.31 KB.
    name: '@medalsocial/booking/react — whole entry, own code',
    contents: "export * from './dist/react/index.mjs';",
    plugins: [OWN_CODE],
    // Raised 23.7 → 25.0 KB for the redesign's opt-in wiring (grown-ups stepper,
    // compact header, «Din time» panel, booked hero, guest-party restore):
    // measured 24.49 KB.
    // Raised 25.0 → 25.6 KB for the calendar link chosen per device (served
    // file, Google Calendar): measured 25.11 KB.
    // Policy horizons, progressive reads and stable test-id wrappers together: 26.94 KB.
    // Raised 27.1 → 27.2 KB for numbered guest grown-ups, `screens.disabledNext` and
    // the adult-word checks: measured 27.10 KB locally, 27.11 KB in CI.
    // Raised 27.2 → 29.2 KB for «Endre e-post» on Min side (`PortalEmailChange`:
    // the two-step sheet and its nb + en copy, ~40 keys a pack). The booking
    // page's budgets above do not move — the portal is not on that path.
    // Measured 29.04 KB.
    // Raised 29.2 → 29.4 KB for the Reserve with Google referral (`rwg_token` kept
    // for the tab and sent with the booking): measured 29.21 KB.
    // Raised 29.4 → 30.2 KB for the wizard accessibility round (steps in the browser's history, `party.skipWhoStep`, the `?kategori=` landing, the steppers' singular/plural): measured 30.11 KB.
    // Raised 30.2 → 30.4 KB for the round's review fixes (history marks carry their visit, a remount takes a marked entry over, entries it cannot show pass through; «book another» keeps `skipWhoStep`): measured 30.30 KB.
    // Raised 30.4 → 30.5 KB for the history bounds (each mark records whether the visit's arrival entry has a page before it; a jump that would leave the tab re-tags the entry instead): measured 30.45 KB.
    // Raised 30.5 → 30.7 KB for the Google Ads click (`adClick`, checked and sent
    // with the booking): measured 30.59 KB.
    // Raised 30.7 → 30.8 KB for the ad source (`adSource`, checked and sent with
    // the booking, kept beside a released nonce): measured 30.62 KB.
    // Raised 30.8 → 31.5 KB for moving a booking further on the manage page
    // (`screens.manageMoveFurther`: week paging, «Hvem som helst», the
    // multi-service sentence, and their nb + en copy). The booking page's
    // budgets above do not move — the manage page is not on that path.
    // Measured 31.37 KB.
    // Raised 31.5 → 32.1 KB for the layout-shift round: the restore gate
    // holds the skeleton of the screen it lands on (confirmation, details
    // or times) instead of one shape for all, the wizard alert sits over
    // the page, and the time skeleton gets the step's own shape props.
    // Measured 31.97 KB.
    // Raised 32.1 → 32.7 KB for the review round: the restore gate names a pending replay (a neutral
    // skeleton), the visit's shape for the time skeleton (`restoreVisitInStorage`,
    // one hidden skeleton per shape) and the party limit; the details skeleton
    // draws the account gate, recap and login row; the alert gets a close button. Measured 32.52 KB.
    // Raised 32.7 → 33.1 KB for the promote review: the details skeleton reserves each guest seat's name and birth-year fields (`restoreGuestsInStorage`, `data-restore-guests`, one hidden fieldset per seat in the server's copy): measured 32.95 KB.
    // Raised 33.1 → 33.8 KB for a stored visit, draft and «book again» name held to the account they belong to (`accountMarker`) and the notice for an unanswered visit: measured 33.52 KB.
    // Raised 33.8 → 34.0 KB to bring the notice for an unanswered visit into view: measured 33.81 KB.
    gzipBytes: 34 * 1024,
  },
];

/** The fixture bundled and minified as a consumer would ship it. */
async function bundled(
  /** @type {string} */ contents,
  /** @type {import('esbuild').Plugin[]} */ plugins = []
) {
  const result = await build({
    plugins,
    stdin: { contents, resolveDir: root, loader: 'js' },
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'neutral',
    external: EXTERNAL,
    write: false,
    logLevel: 'silent',
  });
  return result.outputFiles[0].contents;
}

if (
  !['core/index.mjs', 'react/index.mjs', 'react/wizard/index.mjs', 'react/link/index.mjs'].every(
    (file) => existsSync(join(dist, file))
  )
) {
  console.error('[size-budget] dist/ is missing — run `pnpm build` first.');
  process.exit(1);
}

let failed = false;
for (const budget of BUDGETS) {
  const bytes = gzipSync(await bundled(budget.contents, budget.plugins)).length;
  const ok = bytes <= budget.gzipBytes;
  failed ||= !ok;
  console.log(
    `[size-budget] ${ok ? 'OK  ' : 'OVER'} ${budget.name}: ${(bytes / 1024).toFixed(2)} KB gzip ` +
      `(budget ${(budget.gzipBytes / 1024).toFixed(1)} KB)`
  );
}
if (failed) process.exit(1);
