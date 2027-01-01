/**
 * `useBooking()` — the booking wizard without its markup.
 *
 * Everything `<BookingWizard>` knows lives here, and the wizard is built on
 * it, so the headless path is never second-class: the machine (through
 * `useReducer`), the fetches to the site's own routes under `config.paths.api`
 * (availability, stylists, hours, the submission — the Medal key never leaves
 * the server), the draft / attempt / rebook stores, the restore of a booking
 * a reload or a Vipps login interrupted, the deep-link and «book again»
 * prefill, the 409 slot-taken refresh and the idempotency nonce.
 *
 * What it does NOT own is the page: focus, scrolling, which screen is drawn.
 * Those are the caller's (see `BookingWizard.tsx`).
 *
 * Moved from the source app's wizard shell with its behaviour unchanged; the
 * long-form reasoning for each rule is kept beside the rule.
 */

import { useSearchParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { accountMarker, mayOwnRecord, ownsRecord, UNREAD_ACCOUNT } from '../core/account-marker';
import { adClickOf, type BookingAdClick } from '../core/ad-click';
import { adSourceOf, type BookingAdSource } from '../core/ad-source';
import type { AgeRange } from '../core/age';
import { ATTEMPT_TTL_MS, type BookingAttempt, type SubmittedVisit } from '../core/attempt-store';
import { marketingConsent } from '../core/consent';
import { customerLocaleOf } from '../core/customer-locale';
import { serviceMatches } from '../core/deep-link';
import { stylistDisplayName } from '../core/display-name';
import { DRAFT_MAX_AGE_MS, type WizardDraft, type WizardDraftItem } from '../core/draft-store';
import { captureGoogleReferral, readGoogleReferral } from '../core/google-referral';
import { fill, labelText } from '../core/labels';
import {
  SELF_KEY,
  type WizardAction,
  type WizardItem,
  type WizardPerson,
  type WizardPrefill,
  type WizardService,
  type WizardState,
} from '../core/machine';
import { firstOpeningPerResource } from '../core/next-available';
import { type PartySlot, type SlotsByService, slotKeysFor } from '../core/party-slots';
import { stripVippsReturn, vippsConfirmFrom } from '../core/portal/vipps-return';
import type {
  RestoreGuests,
  RestoreShape,
  RestoreTarget,
  RestoreVisit,
} from '../core/restore-gate';
import type {
  BookingDayDto,
  BookingFamilyMember,
  BookingGuardian,
  BookingResourceDto,
  BookingServiceDto,
  BookingSlotDto,
  BookingSubmission,
} from '../core/types';
import { visitKey, visitServicesOf } from '../core/visit';
import type { BookingKit } from './kit';
import { type BookingOverrides, useBookingKit } from './Provider';

/**
 * What the booking page prefetched on the server. Structurally the `/next`
 * loader's seed; every part but `services` may be missing, and whatever is
 * missing is fetched on demand into the same place.
 */
export interface BookingSeed {
  /** Saved elapsed-day limit; the calendar count is recalculated when the window advances. */
  maxAdvanceDays?: number;
  /** End of the prefetched window, which may be shorter than the selectable horizon. */
  toTs?: number;
  /** The full catalogue. */
  services: BookingServiceDto[];
  /** The stylists, or `null`/absent when they could not be read. */
  resources?: BookingResourceDto[] | null;
  /** Openings by service id, unfiltered by stylist. */
  slots?: Record<string, BookingSlotDto[]>;
  /** The business's hours over the window, by service id. */
  schedules?: Record<string, BookingDayDto[]>;
  /** «Next available» per stylist, by service id. */
  nextAvailable?: Record<string, Record<string, number>>;
  /** The instant the seed's window starts at; pinned once when absent. */
  fromTs?: number;
}

export interface UseBookingOptions extends BookingOverrides {
  seed: BookingSeed;
  /**
   * The business's phone and address for this request, over `config.contact`
   * — what `/next`'s `loadBookingPage` answers as `contact`.
   */
  contact?: { phone?: string | null; address?: string | null };
  /** The parent the page found a portal session for; `null` for a guest. */
  guardian?: BookingGuardian | null;
  /** How many days the window covers. Default `config.window.rangeDays`. */
  rangeDays?: number;
  /**
   * Whether the shell can put a login in front of the visitor again. Under
   * `account.required` a lost session (`/create` → `accountRequired`) is a
   * login when it can — `login.sessionLost` — and an ordinary submit error
   * when it cannot. Default `true`: a headless shell reads `sessionLost`.
   */
  loginOffered?: boolean;
  /**
   * The Google Ads click this visitor arrived with, asked for when the booking
   * is sent. Answer `null` until the visitor has agreed to marketing: the
   * wizard does not know what they agreed to, and sends whatever it is given.
   * Asked each time a booking is built: `null` sends no click. A submission
   * left unanswered is sent again as it was stored, with the click it had,
   * without asking again.
   */
  adClick?: () => BookingAdClick | null | undefined;
  /**
   * The ad this visitor came from, as the site read it off its own landing
   * link (network and campaign name), or `null`. Not a click id and not from
   * a cookie, so it needs no marketing consent. Asked each time a booking is
   * built.
   */
  adSource?: () => BookingAdSource | null | undefined;
}

/** A person's «same as last time», and the note when it was swapped for their age. */
export interface BookingSuggestion {
  service: BookingServiceDto;
  note?: string;
}

/** One booked line on the confirmation. */
export interface ConfirmedLine {
  item: SubmittedVisit['items'][number];
  bookingId: string;
  stylistName: string | null;
  manageHref: string | null;
}

/** The confirmation, once a booking came back. */
export interface BookingConfirmation {
  bookings: Array<{ id: string; manageHref: string | null }>;
  submitted: SubmittedVisit;
  /**
   * The visit as a calendar file the site serves (`paths.calendarPath`), when
   * every booking came back with a manage token. Absent on a confirmation
   * saved before it existed: that one keeps the `data:` file.
   */
  calendarPath?: string | null;
  /**
   * The address the visit was sent with, in memory only: the browser never
   * keeps it, so a confirmation read back after a refresh has none.
   */
  email?: string | null;
}

/**
 * A line item as a draft keeps it. `idOnly` — nobody is logged in — keeps a
 * saved child by its id ALONE: the login the draft waits for decides, and only
 * that child's own parent gets the name back (`reseatFor`).
 */
function draftItem(item: WizardItem, idOnly = false): WizardDraftItem {
  const saved = idOnly && item.bookedForPersonId !== undefined;
  return {
    serviceId: item.service.id,
    // Only when there are some: a one-service line is stored as it always was.
    ...(item.extraServices?.length
      ? { extraServiceIds: item.extraServices.map((service) => service.id) }
      : {}),
    bookedForName: saved ? null : (item.bookedForName ?? null),
    bookedForBirthYear: saved ? null : (item.bookedForBirthYear ?? null),
    adult: item.adult === true,
    personId: item.bookedForPersonId ?? null,
  };
}

/** A draft with no typed name or birth year in it: whoever is looking may be somebody else. */
function namelessDraft(draft: WizardDraft): WizardDraft {
  return {
    ...draft,
    items: draft.items.map((item) => ({
      ...item,
      bookedForName: null,
      bookedForBirthYear: null,
    })),
  };
}

/** How long a replayed submission may take before the restore gate gives up. */
const REPLAY_TIMEOUT_MS = 15_000;

/**
 * `AbortSignal.timeout` where the browser has it, a timer-driven controller
 * where it does not. Safari only gained it in 16, and a booking resumed on an
 * older iPhone threw on the call and showed «we do not know yet» instead of
 * asking.
 */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(controller.abort.bind(controller), ms);
  return controller.signal;
}

/** The three reads the time step waits on. */
export type BookingReadEndpoint = 'availability' | 'resources' | 'schedule';

/** A read the wizard could not use: its endpoint, and the HTTP status (`null`: no answer at all). */
export interface BookingReadError {
  endpoint: BookingReadEndpoint;
  status: number | null;
  /** Bumped per failure, so two identical failures are two events. */
  seq: number;
}

/** How many failed reads the controller keeps for the monitoring tap. */
const READ_ERRORS_KEPT = 20;

/** A non-2xx answer, keeping the status a monitoring tap reports. */
class ReadFailure extends Error {
  constructor(
    readonly endpoint: BookingReadEndpoint,
    readonly status: number
  ) {
    super(`${endpoint} ${status}`);
  }
}

/** The seed's schedules once a retry has moved the window past them. */
const NO_SEEDED_SCHEDULE: Record<string, BookingDayDto[]> = {};

/** «hydrated» only ever flips once; `useSyncExternalStore` wants a subscription. */
function noSubscription(): () => void {
  return () => {
    // Nothing to unsubscribe from.
  };
}

/** The `freshSlots` of a `slotTaken` answer, narrowed to the lost visits' lists. */
function freshSlotsOf(raw: unknown, lost: ReadonlySet<string>): Record<string, BookingSlotDto[]> {
  if (typeof raw !== 'object' || raw === null) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(
      (entry): entry is [string, BookingSlotDto[]] => lost.has(entry[0]) && Array.isArray(entry[1])
    )
  );
}

/**
 * The window query for ONE visit, named by its key (`a` or `a+b`): the first
 * service as `service_id`, the rest as `extra_service_ids`. The extras are
 * added only when there are some, so a one-service visit asks with exactly the
 * URL it always did — the slot cache and every seeded answer are keyed by it.
 */
function windowQuery(
  key: string,
  fromTs: number,
  toTs: number,
  resourceId?: string | null
): URLSearchParams {
  const [serviceId, ...extras] = key.split('+');
  return new URLSearchParams({
    service_id: serviceId,
    ...(extras.length === 0 ? {} : { extra_service_ids: extras.join(',') }),
    // Omitted for «first available»: an empty resource_id would still narrow.
    ...(resourceId ? { resource_id: resourceId } : {}),
    from_ts: String(fromTs),
    to_ts: String(toTs),
  });
}

/**
 * The submission with each line's extras on it. meda's details screen builds
 * the body from its own types, which have one service per line, so the shell
 * is the only place that knows the rest of a person's visit. Index-aligned with
 * the basket the screen was drawn from; a body of another length is not one
 * this basket produced, and is sent as it came rather than with extras pinned
 * to the wrong people.
 */
function withExtraServices(
  submission: BookingSubmission,
  items: ReadonlyArray<SubmittedVisit['items'][number]>
): BookingSubmission | null {
  if (!items.some((item) => (item.extraServices ?? []).length > 0)) return submission;
  // Lines that cannot be matched to the basket are REFUSED, not sent bare: a
  // body without the extras books the first service only, while the card and
  // the calendar entry would describe the whole visit.
  if (submission.items.length !== items.length) {
    console.warn(
      '[@medalsocial/booking] The submission has %d lines for a basket of %d; not sent.',
      submission.items.length,
      items.length
    );
    return null;
  }
  return {
    ...submission,
    items: submission.items.map((line, index) => {
      const extras = items[index].extraServices ?? [];
      return extras.length === 0
        ? line
        : { ...line, extraServiceIds: extras.map((service) => service.id) };
    }),
  };
}

/**
 * Under `account.required`, each line's saved child back on it whatever phone
 * was typed. The details screen sends a person id only under the parent's own
 * number (the phone rule), but with an account required the booking goes on
 * the logged-in parent's contact anyway, so a child sent by name alone would
 * be created there a second time. The machine's id is the line's own: a name
 * typed over a saved child clears it. The route checks every id against the
 * session's own family before it is forwarded.
 */
function withSessionPersons(
  submission: BookingSubmission,
  items: ReadonlyArray<SubmittedVisit['items'][number]>
): BookingSubmission {
  return {
    ...submission,
    items: submission.items.map((line, index) => {
      const personId = items[index]?.bookedForPersonId;
      return personId === undefined ? line : { ...line, bookedForPersonId: personId };
    }),
  };
}

/** What the create route said, narrowed to what the machine can hold. */
function asSubmitFailure(
  code: unknown
): Exclude<NonNullable<WizardState['error']>, 'slotTaken' | 'maxParty'> {
  switch (code) {
    case 'conflict':
    case 'invalidInput':
    case 'unconfigured':
    case 'inProgress':
      return code;
    default:
      return 'upstreamError';
  }
}

/** What the named stylist can do; `undefined` for «nobody named» or «not loaded». */
function serviceIdsOf(
  resources: BookingResourceDto[],
  resourceId: string | null
): readonly string[] | undefined {
  if (resourceId === null) return undefined;
  return resources.find((resource) => resource.id === resourceId)?.serviceIds;
}

/**
 * Whether a create answer is a whole one: exactly one booking, with its own
 * distinct id, per submitted line. Anything else — none, fewer, more, an id
 * missing or repeated — is not a
 * confirmation; the wizard shows it as the generic create failure
 * (`upstreamError`, «we still do not know»), whose attempt survives for the
 * replay under the same idempotency key.
 */
export function isCompleteConfirmation(
  bookings: ReadonlyArray<{ id?: unknown }> | null | undefined,
  itemCount: number
): boolean {
  if (!Array.isArray(bookings) || itemCount <= 0 || bookings.length !== itemCount) return false;
  const ids = bookings.map((booking) => booking?.id);
  // Distinct, too: one id on two lines is two calendar entries with one UID.
  return (
    ids.every((id) => typeof id === 'string' && id.length > 0) && new Set(ids).size === ids.length
  );
}

/**
 * The basket and the create response, zipped by INDEX — each line its OWN
 * booking. Only a whole answer (`isCompleteConfirmation`) gets this far; a line
 * the answer has no booking for is left out rather than handed a sibling's id,
 * which would give two calendar entries one UID.
 */
export function confirmationLines(confirmation: BookingConfirmation): ConfirmedLine[] {
  const { submitted, bookings } = confirmation;
  return submitted.items.flatMap((item, index) => {
    const booking = bookings[index];
    if (booking === undefined) return [];
    return [
      {
        item,
        bookingId: booking.id,
        stylistName: submitted.stylistNames[index] ?? null,
        manageHref: booking.manageHref,
      },
    ];
  });
}

/** Only the stylist the visitor asked for. */
function onlyResource(slots: readonly BookingSlotDto[], resourceId: string): BookingSlotDto[] {
  return slots.filter((slot) => slot.resourceId === resourceId);
}

/** What a link asked for that needs no service to be true yet. */
interface DeepLink {
  category: string | null;
  stylist: string | null;
  party: number | null;
  seat: { children: number } | { adult: true } | null;
}

/** The catalogue a prefill is checked against: what step 2 lets the visitor TAP. */
function prefillCatalogue(services: BookingServiceDto[], resources: BookingResourceDto[]) {
  return { services: services.filter((service) => service.bookableOnline), resources };
}

/** A stylist without a service is nothing to finish. */
function stylistLeftToFill(prefill: WizardPrefill | null): WizardPrefill | null {
  return prefill?.serviceId && prefill.resourceId ? prefill : null;
}

/** Whether the stylist list can now vouch for the pending link. */
function canFinishStylist(
  pending: WizardPrefill | null,
  resources: BookingResourceDto[],
  primaryVisit: string | null
): pending is WizardPrefill {
  return pending !== null && resources.length > 0 && primaryVisit === pending.serviceId;
}

/**
 * A saved child as the person the machine seats: by `personId` when Medal has
 * one, else by their PLACE in the profile with name and year beside it, so two
 * «Emma 2018» are two seats and a reordered list matches nobody.
 */
export function personForChild(child: BookingFamilyMember, index: number): WizardPerson {
  return {
    key: child.personId ? `p:${child.personId}` : `n:${index}:${child.name}:${child.birthYear}`,
    name: child.name,
    birthYear: child.birthYear,
    ...(child.personId ? { personId: child.personId } : {}),
    ...(child.birthMonth ? { birthMonth: child.birthMonth } : {}),
  };
}

/** The pure parts of the wizard's setup, bound to one kit. */
function setupFor(kit: BookingKit) {
  const { config, wizard, deepLinks } = kit;
  const q = config.query;

  /** «Bestill igjen» (`?service=&stylist=`) or a marketing `?tjeneste=` link, or `null`. */
  function prefillFromQuery(
    query: URLSearchParams | null,
    services: BookingServiceDto[]
  ): WizardPrefill | null {
    if (query === null) return null;
    const linked = query.get(q.service);
    const linkedService = linked
      ? services.find((service) => service.bookableOnline && serviceMatches(service, linked))
      : undefined;
    const serviceId = query.get(q.rebookService) || linkedService?.id || null;
    const resourceId = query.get(q.rebookStylist) || (serviceId ? query.get(q.stylist) : null);
    if (!serviceId && !resourceId) return null;
    return {
      serviceId,
      resourceId,
      party: serviceId ? deepLinks.parseParty(query.get(q.party)) : null,
    };
  }

  function deepLinkFromQuery(query: URLSearchParams | null): DeepLink {
    return {
      category: deepLinks.parseCategory(query?.get(q.category)),
      stylist: query?.get(q.stylist)?.trim() || null,
      party: deepLinks.parseParty(query?.get(q.party)),
      seat: deepLinks.impliedParty(query),
    };
  }

  /** One grown-up seated, as the adult chip does. */
  function withAdult(): WizardState {
    return wizard.reduce(wizard.initialState(), {
      type: 'choosePeople',
      people: [{ key: 'adult', adult: true }],
      advance: true,
    });
  }

  /** `n` guest children seated, clamped to the chips there are. */
  function withGuests(party: number): WizardState {
    const count = Math.min(Math.max(1, party), wizard.maxPeople);
    const people = Array.from({ length: count }, (_, index) => wizard.guestChild(index + 1));
    return wizard.reduce(wizard.initialState(), { type: 'choosePeople', people, advance: true });
  }

  /** `state` with the link's service held for step 1, when the catalogue has it. */
  function heldLink(
    state: WizardState,
    prefill: WizardPrefill | null,
    services: BookingServiceDto[],
    resources: BookingResourceDto[]
  ): WizardState {
    const service = prefill?.serviceId
      ? prefillCatalogue(services, resources).services.find(
          (entry) => entry.id === prefill.serviceId
        )
      : undefined;
    return service === undefined ? state : wizard.reduce(state, { type: 'holdService', service });
  }

  /**
   * Where the wizard starts: empty, or with the link folded in — in the
   * reducer's initialiser, so the server render already shows that step.
   */
  function initialWizardState(
    prefill: WizardPrefill | null,
    services: BookingServiceDto[],
    resources: BookingResourceDto[],
    seat: DeepLink['seat'] = null,
    familyKnown = false,
    /** `party.skipWhoStep` for a parent with nobody saved: their own seat, over any link. */
    seatSelf = false
  ): WizardState {
    // A parent the page knows is asked who is coming FIRST, whatever the link says.
    if (familyKnown) return heldLink(wizard.initialState(), prefill, services, resources);
    // `party.askWhoFirst: false`: a guest starts on step 2 as the common visit —
    // one child where the site has a children's menu, else one grown-up — and
    // step 1 stays one tap back for a party. `party.skipWhoStep` has no step 1
    // to change the seat on, so it seats the grown-up booking for themselves
    // (a guest's `?hvem=barn` link still seats a child; a logged-in parent with
    // nobody saved is always their own seat — `seatSelf`).
    const unasked =
      config.party.skipWhoStep === true
        ? ({ adult: true } as const)
        : config.party.askWhoFirst
          ? null
          : kit.childCategory !== null
            ? { children: 1 }
            : ({ adult: true } as const);
    const seated = seatSelf ? ({ adult: true } as const) : (seat ?? unasked);
    const base = seated !== null && 'adult' in seated ? withAdult() : wizard.initialState();
    const state =
      prefill === null
        ? seated === null
          ? wizard.initialState()
          : 'adult' in seated
            ? withAdult()
            : withGuests(seated.children)
        : wizard.applyPrefill(base, prefill, prefillCatalogue(services, resources));
    // `screens.guestParty`: a guest still on step 1 with nobody chosen — no
    // link, or a link that holds a service for step 1 — starts on the common
    // answer, one child, already in the state, so the server-rendered step
    // shows «1» and a live «next». A link that seats people stays as it was.
    // `party.guestStartEmpty` leaves it empty: the guest picks, a grown-up as
    // readily as a child.
    if (
      config.screens.guestParty &&
      !config.party.guestStartEmpty &&
      seated === null &&
      state.step === 'who' &&
      state.people.length === 0
    ) {
      return wizard.reduce(state, {
        type: 'choosePeople',
        people: [wizard.guestChild(1)],
        advance: false,
      });
    }
    return state;
  }

  return { prefillFromQuery, deepLinkFromQuery, heldLink, initialWizardState };
}

const CONTACT_FIELDS = ['name', 'phone', 'email'] as const;
/** Contact fields by value, each only while a profile still owns it. */
type ProfileOwned = Partial<Record<(typeof CONTACT_FIELDS)[number], string>>;

/** The site's answer, checked. A callback that throws loses the click, never the booking. */
function siteAdClick(read: UseBookingOptions['adClick']): BookingAdClick | null {
  try {
    return adClickOf(read?.());
  } catch {
    return null;
  }
}

/** The site's answer, checked. A callback that throws loses the source, never the booking. */
function siteAdSource(read: UseBookingOptions['adSource']): BookingAdSource | null {
  try {
    return adSourceOf(read?.());
  } catch {
    return null;
  }
}

export function useBooking(options: UseBookingOptions) {
  const { kit } = useBookingKit(options, options.contact);
  const { config, labels, wizard, clock, age, phone, deepLinks } = kit;
  const services = options.seed.services;
  const arrivedAs = options.guardian ?? null;
  const rangeDays = options.rangeDays ?? config.window.rangeDays;
  const setup = useMemo(() => setupFor(kit), [kit]);

  /**
   * Who logged in from the login sheet — and whether anybody did, which is
   * not the same question: a good code whose profile read failed is still a
   * logged-in parent, who must not be offered the login again.
   */
  const [signedIn, setSignedIn] = useState<{ guardian: BookingGuardian | null } | null>(null);
  /**
   * The create route said nobody is logged in (`accountRequired`): the session
   * the page arrived with — or the one taken here — has run out. From then on
   * the parent the page found is not trusted; only a fresh login is. Sticky:
   * a fresh login clears `sessionLost` (the notice), never this.
   */
  const [arrivalExpired, setArrivalExpired] = useState(false);
  /** The gate is back because the session ran out — until the next login. */
  const [sessionLost, setSessionLost] = useState(false);
  /** An earlier visit was sent, never answered, and is not this visitor's to re-send. */
  const [notice, setNotice] = useState<{ owner: string | null } | null>(null);
  const arrivedAsNow = arrivalExpired ? null : arrivedAs;
  // A login decides who the parent is, even one whose profile read failed:
  // falling back to who ARRIVED would hand account B the family and
  // details of account A, whose seats `signIn` has just let go.
  const guardian = signedIn === null ? arrivedAsNow : signedIn.guardian;
  /** Whose the tab's stored records are; `null` for a guest. */
  const account =
    guardian?.account ??
    accountMarker(guardian?.email) ??
    (signedIn !== null || arrivedAsNow !== null ? UNREAD_ACCOUNT : null);
  /** Whose visit is on the screen since their session ran out: its draft stays theirs. */
  const lapsed = useRef<string | null>(null);

  // The link, read ONCE, in the initialisers: a prefill that re-applied later
  // would answer questions the visitor has since changed their mind about.
  const query: URLSearchParams | null = useSearchParams();
  const [prefill] = useState(() => setup.prefillFromQuery(query, services));
  const [deepLink] = useState(() => setup.deepLinkFromQuery(query));
  // Google's Book link carries `rwg_token`: kept for this tab, sent with the booking.
  const [landingSearch] = useState(() => query?.toString() ?? '');
  useEffect(() => {
    captureGoogleReferral(landingSearch);
  }, [landingSearch]);
  const deepLinkPending = useRef(prefill === null || prefill.serviceId == null);
  const [linked] = useState(() => prefill !== null || deepLinks.hasDeepLink(query));
  const [vippsResumePath] = useState(() => deepLinks.resumePath(query));
  const [resuming] = useState(() => query?.get(config.query.resume) === '1');
  const [vippsConfirm] = useState<{ to: string | null } | null>(
    () => vippsConfirmFrom(query) ?? null
  );

  // The address bar is cleaned straight after the first render: the marker and
  // the masked address must not stay in the history entry.
  useEffect(() => {
    if (vippsConfirm !== null) stripVippsReturn();
  }, [vippsConfirm]);
  /** `false` on the server and through hydration, `true` from the first render after it. */
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false
  );
  /** What the restore gate needs to predict the screen and the visit's shape. */
  const restoreShape = useMemo<RestoreShape>(
    () => ({
      maxPeople: config.party.maxPeople,
      surcharged: services
        .filter((service) => service.bookableOnline && service.weekendSurchargePct > 0)
        .map((service) => service.id),
      // Who is logged in at mount is who the restore reseats saved children for.
      family:
        arrivedAs === null
          ? null
          : arrivedAs.family.flatMap((child) => (child.personId ? [child.personId] : [])),
    }),
    [config.party.maxPeople, services, arrivedAs]
  );
  // The screen a restore will land on, so the skeleton held up meanwhile has
  // its shape — and for the times, the shape of the visit coming back.
  const [restoreTarget] = useState<RestoreTarget | null>(
    () =>
      (typeof window !== 'undefined' &&
        kit.restoreGate.restoreTargetInStorage(
          kit.attempts.ATTEMPT_STORAGE_KEY,
          ATTEMPT_TTL_MS,
          kit.drafts.DRAFT_STORAGE_KEY,
          DRAFT_MAX_AGE_MS,
          linked,
          resuming,
          restoreShape.maxPeople
        )) ||
      null
  );
  const [restoreVisit] = useState<RestoreVisit | null>(() =>
    restoreTarget === 'when'
      ? kit.restoreGate.restoreVisitInStorage(
          kit.drafts.DRAFT_STORAGE_KEY,
          restoreShape.maxPeople,
          restoreShape.surcharged
        )
      : null
  );
  const [restoreGuests] = useState<RestoreGuests | null>(() =>
    restoreTarget === 'details'
      ? kit.restoreGate.restoreGuestsInStorage(
          kit.drafts.DRAFT_STORAGE_KEY,
          restoreShape.maxPeople,
          restoreShape.family ?? null
        )
      : null
  );
  const restoreExpected = restoreTarget !== null;
  const [restoreSettled, setRestoreSettled] = useState(false);
  const restoring = restoreExpected && !restoreSettled;
  const [state, dispatch] = useReducer(wizard.reduce, prefill, (initial) =>
    setup.initialWizardState(
      initial,
      services,
      options.seed.resources ?? [],
      deepLink.seat,
      // With `party.skipWhoStep`, a parent with nobody saved has no one to
      // choose: they book for themselves («Meg selv», once seated).
      arrivedAs !== null && !(config.party.skipWhoStep && arrivedAs.family.length === 0),
      arrivedAs !== null && config.party.skipWhoStep === true && arrivedAs.family.length === 0
    )
  );

  /** Children a logged-in parent added from step 1 during this visit. */
  const [addedChildren, setAddedChildren] = useState<BookingFamilyMember[]>([]);
  const family = useMemo(
    () => (guardian === null ? null : [...guardian.family, ...addedChildren]),
    [guardian, addedChildren]
  );
  /**
   * `party.skipWhoStep`, while there is nobody to choose — a guest, or a
   * parent with no one saved. A family keeps the question.
   */
  const whoSkipped = config.party.skipWhoStep === true && (family === null || family.length === 0);
  /**
   * Guest chairs an account change left standing for a seat with services —
   * the previous parent's child unseated, or a sent visit's child nobody could
   * vouch for — which `seatFamily` keeps: they are the visit being booked.
   */
  const [keptSeats, setKeptSeats] = useState<readonly string[]>([]);
  /** Guest seats go when a family appears over them (`seatFamily`). */
  const guestSeated =
    family !== null &&
    state.people.some((person) => wizard.isGuestSeat(person) && !keptSeats.includes(person.key));
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-asked on every step change, as the source did.
  useEffect(() => {
    if (guestSeated) dispatch({ type: 'seatFamily', keep: keptSeats });
  }, [guestSeated, state.step]);
  /**
   * The saved child behind each guest chair a visit was rebuilt into while
   * nobody was logged in (`restoreDraft`), by seat key — names left out — for
   * the next login to claim by id (`reseatFor`).
   */
  const awaitingIds = useRef<Map<string, string> | null>(null);

  /**
   * The account the party's saved children were seated under — its e-mail,
   * `null` before anybody. Kept across a lost session on purpose: the seats
   * outlive it, held under the gate, and it is the NEXT login that decides
   * whether they still fit (`reseatFor`).
   */
  const seatedFor = useRef<string | null>(arrivedAs?.email ?? null);
  useEffect(() => {
    if (guardian !== null) seatedFor.current = guardian.email;
  }, [guardian]);

  /**
   * A login from the sheet or the gate, before it lands: when it is ANOTHER
   * account than the one the party was seated under — or one whose profile
   * nobody could read — the previous parent's children are not this one's to
   * book. Their seats become guest chairs (the services and the hour stay),
   * and what the old parent added here goes with them. Only a person id says
   * a child is the new parent's too: a child without one is matched by place,
   * name and year, which two families can share. A guest chair rebuilt from a
   * sent visit while nobody was logged in (`awaitingIds`) is this parent's
   * child again when the id is theirs, and stays a blank chair when it is not;
   * a login with no readable profile decides nothing, so the ids wait on for
   * the next one — including those of the seats it just let go, which the
   * next readable login claims back when they are its own. In the same batch as the login, so the form it opens never draws the old
   * names; the chairs it leaves keep their services on a step back.
   */
  function reseatFor(who: BookingGuardian | null) {
    const before = seatedFor.current;
    const now = who?.email ?? null;
    const awaiting = who === null ? null : awaitingIds.current;
    seatedFor.current = now;
    if (who !== null) awaitingIds.current = null;
    const switched = before !== null && before !== now;
    if (!switched && awaiting === null) return;
    if (switched) setAddedChildren([]);
    const theirs = who?.family ?? [];
    const keys: string[] = [];
    const into: Record<string, WizardPerson> = {};
    for (const person of state.people) {
      const id = awaiting?.get(person.key) ?? person.personId;
      const at = theirs.findIndex((child) => id !== undefined && child.personId === id);
      if (at !== -1 && person.personId === id) continue;
      if (at !== -1) into[person.key] = personForChild(theirs[at], at);
      if (
        at !== -1 ||
        (switched &&
          // Grown-ups — «Meg selv» and the stepper's `adult:2` — are nobody's
          // saved child: whoever is logged in, they are the same chair.
          !person.adult &&
          (person.personId !== undefined || !wizard.isGuestSeat(person)))
      ) {
        keys.push(person.key);
      }
    }
    const action = { type: 'unseatPeople', keys, into } as const;
    const after = wizard.reduce(state, action).people;
    const kept = after.filter(
      (person, index) =>
        wizard.isGuestSeat(person) &&
        (keys.includes(state.people[index].key) || awaiting?.has(person.key))
    );
    setKeptSeats((current) => [...current, ...kept.map((person) => person.key)]);
    if (who === null && switched) {
      const waiting = new Map(awaitingIds.current ?? []);
      after.forEach((person, index) => {
        const before = state.people[index];
        if (keys.includes(before.key) && before.personId !== undefined) {
          waiting.set(person.key, before.personId);
        }
      });
      awaitingIds.current = waiting.size > 0 ? waiting : null;
    }
    if (keys.length > 0) dispatch(action);
  }

  /** A stylist a party link named, applied once the family reaches step 3. */
  const partyStylist = useRef<string | null>(
    arrivedAs !== null ? (prefill?.resourceId ?? deepLink.stylist) : null
  );
  const childByKey = useMemo(
    () => new Map((family ?? []).map((child, index) => [personForChild(child, index).key, child])),
    [family]
  );

  // Pinned: the seeded slots and the day strip describe the same days. Moved
  // only by a retry on a later business day (`refresh`), which drops the seed
  // with it — a tab left open overnight would otherwise ask about yesterday.
  const [fromTs, setFromTs] = useState(() => options.seed.fromTs ?? Date.now());
  const maxAdvanceDays = options.seed.maxAdvanceDays;
  const { toTs, days } = useMemo(
    () =>
      clock.window(
        fromTs,
        maxAdvanceDays === undefined
          ? rangeDays
          : clock.daysBetween(fromTs, fromTs + maxAdvanceDays * 86_400_000) + 1
      ),
    [clock, fromTs, rangeDays, maxAdvanceDays]
  );
  /** The business date the ages on steps 1 and 2 are read on: the chosen day, else today. */
  const ageDayKey = clock.dayKey(state.startTs ?? fromTs);

  /** A child's age on the business day `dayKey`; `null` for a grown-up or an unknown year. */
  function personAge(person: WizardPerson, dayKey: string): AgeRange | null {
    if (person.adult || person.birthYear === undefined) return null;
    return age.ageOnDay(person.birthYear, person.birthMonth, dayKey);
  }

  /** «Samme som sist»: the child's last visit, where it is still taken online. */
  const suggestionFor = (person: WizardPerson): BookingSuggestion | null => {
    const serviceId = childByKey.get(person.key)?.lastVisit?.serviceId;
    if (!serviceId) return null;
    const bookable = services.filter((entry) => entry.bookableOnline);
    const last = bookable.find((entry) => entry.id === serviceId);
    if (!last) return null;
    // Age on the appointment day, not the day of the last visit.
    const ageNow = personAge(person, ageDayKey);
    if (age.fitsAge(last, ageNow)) return { service: last };
    const grownUp = age.grownUpEquivalent(last, bookable, ageNow);
    if (!grownUp) return null;
    return {
      service: grownUp,
      note: fill(labels['wizard.suggestion.outgrown'], {
        last: last.name,
        name: person.name ?? labelText(labels['wizard.suggestion.someone']),
        next: grownUp.name,
      }),
    };
  };
  const pendingStylist = useRef(stylistLeftToFill(prefill));

  /**
   * Unfiltered openings, keyed by VISIT (`visitKey`): a service id for a
   * one-service visit — which is all the server seed ever holds — and `a+b`
   * for a person having both, whose list is the server's answer for the whole
   * visit rather than either service's own.
   */
  const [prefetch] = useState(options.seed);
  const prefetchToTs = prefetch.toTs ?? fromTs;
  const seedCoversWindow = options.seed.toTs === undefined || options.seed.toTs >= toTs;
  const [slots, setSlots] = useState<Record<string, readonly BookingSlotDto[]>>(
    () => options.seed.slots ?? {}
  );
  /**
   * What each visit's reads have answered so far, for the next read to go on
   * from. The openings and the date they reach are ONE record: a read that
   * restarts before React has rendered the last answer would otherwise skip
   * that range as read, and publish the visit without its openings. Dropping
   * openings replaces the whole object, so a read still in flight can tell.
   */
  const slotsRead = useRef<Record<string, { through: number; slots: readonly BookingSlotDto[] }>>(
    Object.fromEntries(
      Object.entries(options.seed.slots ?? {}).map(([key, list]) => [
        key,
        { through: seedCoversWindow ? toTs : prefetchToTs, slots: list },
      ])
    )
  );
  /** The date a visit is read through; a dropped record can precede its render. */
  const readUntil = (key: string) => slotsRead.current[key]?.through ?? fromTs;
  const [slotsFailed, setSlotsFailed] = useState(false);
  const [resources, setResources] = useState<BookingResourceDto[]>(
    () => options.seed.resources ?? []
  );
  /** Whether the stylist list has been answered at all — seeded, fetched or failed. */
  const [resourcesKnown, setResourcesKnown] = useState(() => options.seed.resources != null);
  const [seededNextAvailable, setSeededNextAvailable] = useState(() =>
    options.seed.resources && seedCoversWindow ? (options.seed.nextAvailable ?? {}) : {}
  );
  const [initialSchedule] = useState(() => options.seed.schedules ?? {});
  /** Set once a retry has moved the window past the seed's day; the seed no longer answers. */
  const [seedRetired, setSeedRetired] = useState(false);
  const usablePrefetch =
    !seedCoversWindow && !seedRetired && prefetch.fromTs === fromTs ? prefetch : undefined;
  const seededSchedule = seedRetired ? NO_SEEDED_SCHEDULE : initialSchedule;
  /** The last «next available» answer, and for WHICH visit (its key). */
  const [fetchedNextAvailable, setFetchedNextAvailable] = useState<{
    key: string;
    times: Record<string, number>;
    complete: boolean;
    failed?: boolean;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  /**
   * The attempt (and its nonce), null until the browser has it: storage does
   * not exist during the server render, and reading it in an initialiser
   * would give the two sides different trees.
   */
  const [attempt, setAttempt] = useState<BookingAttempt | null>(null);
  /** The submission whose answer is still unknown; a retry resends THAT body. */
  const [pendingAttempt, setPendingAttempt] = useState<NonNullable<
    BookingAttempt['pending']
  > | null>(null);
  const submissionNonce = attempt?.nonce;
  /** The instant that was taken while the visitor was filling in the form. */
  const [takenSlotTs, setTakenSlotTs] = useState<number | null>(null);
  /** Set once, by a successful submission — one entry per line item. */
  const [confirmed, setConfirmed] = useState<BookingConfirmation | null>(null);

  const resumed = useRef(false);
  /** The whole «book again» link, kept to apply AGAIN after a refused replay. */
  const rebookLink = useRef<WizardPrefill | null>(prefill);
  const latestResources = useRef(resources);
  useEffect(() => {
    latestResources.current = resources;
  }, [resources]);

  // The child's name a «book again» tap stashed for this tab, taken once.
  const applyRebookWho = () => {
    const who = kit.rebook.takeRebookWho(account);
    if (who === null) return;
    rebookLink.current = { ...(rebookLink.current ?? {}), who };
    // A known parent: seat THEIR child by id, for a name exactly one child has.
    const known = guardian?.family ?? [];
    const named = known.filter((child) => child.name === who);
    if (named.length === 1) {
      const service = state.items[0]?.service ?? state.pendingService;
      dispatch({
        type: 'choosePeople',
        people: [personForChild(named[0], known.indexOf(named[0]))],
        services: [service],
      });
      if (service !== null) dispatch({ type: 'pickServiceFor', index: 0, service });
      return;
    }
    dispatch({ type: 'prefill', prefill: { who }, catalogue: prefillCatalogue(services, []) });
  };

  /** Put the «book again» link back onto a wizard that has just started over, once. */
  const restartFromLink = () => {
    const link = rebookLink.current;
    if (link === null) return;
    rebookLink.current = null;
    const current = latestResources.current;
    if (guardian !== null) {
      const held = setup.heldLink(wizard.initialState(), link, services, current);
      dispatch({ type: 'holdService', service: held.pendingService });
      partyStylist.current = link.resourceId ?? null;
      return;
    }
    dispatch({ type: 'prefill', prefill: link, catalogue: prefillCatalogue(services, current) });
    if (current.length === 0) pendingStylist.current = stylistLeftToFill(link);
  };

  /** The stylists a restored slot was booked with, until the catalogue can vouch for them. */
  const restoredStylists = useRef<string[] | null>(null);

  /**
   * A logged-in parent's saved children back in their chairs: each draft line
   * whose stored `personId` is a child of THIS guardian's family is reseated as
   * that child (`choosePeople`, then its service again), so it is submitted
   * with `booked_for_person_id` as it would have been without the round trip.
   * An id the family does not have — another parent's, a child removed since,
   * a hand-edited jar — is ignored, and its line restores as a name and a year
   * exactly as a draft without ids does. Returns the reseated line indexes.
   */
  const reseatFamily = (
    draft: WizardDraft,
    lines: BookingServiceDto[],
    seats: readonly WizardPerson[] | null
  ): Set<number> => {
    const reseated = new Set<number>();
    if (family === null) return reseated;
    const keys = new Set<string>();
    // The seats just built, for the lines that are not reseated: the draft's
    // own (`seats`), or — a draft without adult flags — those `pickService` /
    // `addService` made (`peopleFor`). A parent known at mount starts with
    // nobody seated (`initialWizardState`), so each of those is a guest chair.
    // A grown-up's line is never a saved child's.
    const people = draft.items.map((item, index) => {
      const built = seats?.[index] ?? wizard.guestChild(index + 1);
      const at =
        item.personId && !item.adult
          ? family.findIndex((child) => child.personId === item.personId)
          : -1;
      const child = at === -1 ? null : personForChild(family[at], at);
      if (child === null || keys.has(child.key)) {
        keys.add(built.key);
        return built;
      }
      keys.add(child.key);
      reseated.add(index);
      return child;
    });
    if (reseated.size === 0) return reseated;
    dispatch({ type: 'choosePeople', people });
    for (const index of reseated) {
      dispatch({ type: 'pickServiceFor', index, service: lines[index] });
    }
    return reseated;
  };

  /**
   * Each draft line's extras back on it, through `toggleServiceFor` like a tap.
   * Returns whether EVERY extra came back. The machine's refusals are checked
   * here first rather than read off its state, which a dispatch does not hand
   * back: an id the catalogue no longer books, one already on the line (a
   * toggle would take it OFF again), one past `maxServicesPerPerson`, or one
   * more taker than the service's `maxPerBooking` — each is skipped, as an
   * unknown main service is, and makes the answer `false`.
   */
  const restoreExtras = (
    draft: WizardDraft,
    lines: BookingServiceDto[],
    bookable: ReadonlyMap<string, BookingServiceDto>
  ): boolean => {
    let whole = true;
    const lists = lines.map((service) => [service]);
    draft.items.forEach((item, index) => {
      for (const id of item.extraServiceIds ?? []) {
        const service = bookable.get(id);
        const list = lists[index];
        const takers = lists.filter((other) => other.some((entry) => entry.id === id)).length;
        if (
          service === undefined ||
          list.some((entry) => entry.id === id) ||
          list.length >= config.party.maxServicesPerPerson ||
          takers + 1 > service.maxPerBooking
        ) {
          whole = false;
          continue;
        }
        list.push(service);
        dispatch({ type: 'toggleServiceFor', index, service });
      }
    });
    return whole;
  };

  /**
   * The draft as today's rules can seat it. The site may have changed while
   * the visitor was at Vipps: a lower `party.maxPeople`, a lower
   * `maxPerBooking`, or `screens.adultStepper` / `guestParty` off — after which a
   * second grown-up is a seat no step 1 can draw or untick. Seated whole, such
   * a party is refused whole and the visit is lost, so each line that no
   * longer fits is left out instead, and the rest come back. The hour goes
   * with any line left out: it was free for the visit as it was.
   */
  const fitDraft = (
    draft: WizardDraft,
    bookable: ReadonlyMap<string, BookingServiceDto>
  ): WizardDraft => {
    // The «Voksne» stepper step 1 draws — the guest's, and «Meg selv»'s
    // under a family — exists only with both switches (`BookingWizard`).
    const countsGrownUps = config.screens.guestParty && config.screens.adultStepper;
    const kept: number[] = [];
    const takers = new Map<string, number>();
    let grownUps = 0;
    draft.items.forEach((item, index) => {
      if (kept.length >= config.party.maxPeople) return;
      if (item.adult === true && grownUps > 0 && !countsGrownUps) return;
      const taken = takers.get(item.serviceId) ?? 0;
      // Every line's service is bookable: `restoreDraft` checked before fitting.
      if (taken + 1 > (bookable.get(item.serviceId) as BookingServiceDto).maxPerBooking) return;
      takers.set(item.serviceId, taken + 1);
      if (item.adult === true) grownUps += 1;
      kept.push(index);
    });
    if (kept.length === draft.items.length) return draft;
    return {
      ...draft,
      items: kept.map((index) => draft.items[index]),
      seatResourceIds: draft.seatResourceIds?.filter((_, index) => kept.includes(index)),
      startTs: null,
      resolvedResourceId: null,
      partyResourceIds: null,
    };
  };

  /**
   * The booking a Vipps login interrupted, rebuilt through the machine's own
   * actions — so it obeys every rule a tapped one does — and trusting nothing
   * beyond the catalogue.
   */
  const restoreDraft = (saved: WizardDraft) => {
    const bookable = new Map(
      services.filter((service) => service.bookableOnline).map((service) => [service.id, service])
    );
    if (saved.items.length === 0 || saved.items.some((item) => !bookable.has(item.serviceId))) {
      return;
    }
    // Never empty: the first line always fits.
    const draft = fitDraft(saved, bookable);
    const resolved = draft.items.map((item) => bookable.get(item.serviceId)) as [
      BookingServiceDto,
      ...BookingServiceDto[],
    ];
    const [first, ...rest] = resolved;

    // The seats as step 1 draws them: children and grown-ups each counted on
    // their own (`guest:1`, `adult`, `adult:2`), so the party the visitor sees
    // after a restore is the one a tap there would make. Under a family the
    // first grown-up is «Meg selv», the stepper's seat 1, and the rest follow
    // it; its children are reseated from their ids below (`reseatFamily`).
    let children = 0;
    let adults = 0;
    const guestSeatOf = draft.items.map((item) => {
      if (!item.adult) return wizard.guestChild(++children);
      adults += 1;
      return family !== null && adults === 1
        ? { key: SELF_KEY, adult: true }
        : wizard.guestAdult(adults);
    });
    // Nobody to vouch for a saved child's id: its chair waits for the next login.
    if (family === null) {
      const ids = new Map<string, string>();
      draft.items.forEach((item, index) => {
        if (item.personId && !item.adult) ids.set(guestSeatOf[index].key, item.personId);
      });
      awaitingIds.current = ids.size > 0 ? ids : null;
    }
    // Seated as they left whenever the draft says who was a grown-up; a draft
    // from before the flag rebuilds its seats as children, the old way.
    const flagged = draft.items.every((item) => typeof item.adult === 'boolean');
    if (flagged) {
      dispatch({ type: 'choosePeople', people: guestSeatOf, advance: true });
      // Each person's service on their own seat: `pickService` keeps one
      // person and `addService` seats the rest as children, which turned a
      // restored «child + me» into two children.
      resolved.forEach((service, index) => {
        dispatch({ type: 'pickServiceFor', index, service: service as BookingServiceDto });
      });
      // On to the times, as `pickService` does: a draft without one (or whose
      // extra did not come back) is picked again there, not on step 2.
      dispatch({ type: 'goToStep', step: 'when' });
    } else {
      dispatch({ type: 'pickService', service: first });
      // Every line resolved (checked above), so `rest` holds services only.
      for (const service of rest as BookingServiceDto[]) dispatch({ type: 'addService', service });
    }
    const reseated = reseatFamily(
      draft,
      resolved as BookingServiceDto[],
      flagged ? guestSeatOf : null
    );
    // After the seats are final (a reseat moves people, and their extras with
    // them) and before the stylist, so no toggle is refused for a preference
    // the draft is about to restore anyway.
    const wholeVisits = restoreExtras(draft, resolved as BookingServiceDto[], bookable);
    // Before the stylist: `setPartyMode('parallel')` drops the preference. A
    // mode the parent picked comes back as theirs, either way, so
    // `party.adultTogether` cannot re-decide it; one the default picked is
    // re-derived from the same seats, and stays the default's to change.
    if (draft.partyModeChosen !== false) {
      dispatch({ type: 'setPartyMode', mode: draft.partyMode });
    }
    dispatch({ type: 'pickResource', resourceId: draft.resourceId });
    // After the seats and the mode: each person's own stylist, by their seat.
    draft.seatResourceIds?.forEach((resourceId, index) => {
      if (resourceId !== null) {
        dispatch({ type: 'pickSeatResource', index, resourceId });
      }
    });
    draft.items.forEach((item, index) => {
      // A reseated child's name and year are the family's own, already on the line.
      if (reseated.has(index)) return;
      if (item.bookedForName !== null) {
        dispatch({
          type: 'setItemField',
          index,
          field: 'bookedForName',
          value: item.bookedForName,
        });
      }
      if (item.bookedForBirthYear !== null) {
        dispatch({
          type: 'setItemField',
          index,
          field: 'bookedForBirthYear',
          value: item.bookedForBirthYear,
        });
      }
    });

    // The hour was chosen for the visits as they were. One that came back
    // shorter — an extra retired since, or one the rules now refuse — would be
    // submitted at a time that was only ever free for the longer visit (or
    // offered for the shorter one by nobody), so the visitor picks again.
    if (draft.startTs === null || !wholeVisits) return;
    if (draft.partyResourceIds !== null && draft.partyResourceIds.length === resolved.length) {
      restoredStylists.current = draft.partyResourceIds;
      dispatch({
        type: 'pickPartySlot',
        startTs: draft.startTs,
        resourceIds: draft.partyResourceIds,
        mode: draft.partyMode,
      });
      return;
    }
    restoredStylists.current =
      draft.resolvedResourceId === null ? null : [draft.resolvedResourceId];
    dispatch({ type: 'pickSlot', startTs: draft.startTs, resourceId: draft.resolvedResourceId });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: once per mount; the ref, not the dependencies, makes it so.
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const replay = restoreFromStorage();
    if (replay === null) setRestoreSettled(true);
    else void replay.finally(() => setRestoreSettled(true));
  }, []);

  /** What the mount effect restores, in order; the replay when it started one. */
  function restoreFromStorage(): Promise<void> | null {
    let stored = kit.attempts.readAttempt();
    const owner = stored.owner ?? null;
    // Another account's visit — or an account's, now that nobody is logged in
    // — is neither shown nor re-sent.
    if (!ownsRecord(owner, account)) {
      // With either side unknown it may still be this visitor's own.
      const unsure = mayOwnRecord(owner, account);
      const sent = stored.pending;
      if (sent !== undefined) {
        // It keeps its nonce only, as on `accountRequired`: the same parent's
        // resend must meet it.
        const { adClick, adSource, locale } = sent.submission;
        kit.attempts.releasePending(
          stored,
          adClick ?? null,
          adSource ?? null,
          true,
          locale ?? null
        );
        stored = kit.attempts.readAttempt();
        // Probably the same person, whose session ran out or began between two
        // loads: the same hour with no name on the screen, and the login again
        // where booking needs one. A link they just followed comes first.
        if (unsure && !linked) {
          kit.rebook.takeRebookWho(account);
          setAttempt(stored);
          setNotice({ owner });
          // Still that account's: the next login must not claim it as a guest's.
          lapsed.current = owner;
          rebuildSubmitted(sent.submitted, true);
          if (account === null && config.account.required && options.loginOffered !== false) {
            setSessionLost(true);
          }
          return null;
        }
      } else if (stored.confirmed !== undefined) {
        // A login as the address it was booked with has it back. Otherwise it
        // is hidden but kept while unsure: it may be the only copy of the
        // manage links.
        const address = accountMarker(guardian?.email);
        if (address !== null && stored.confirmed.contact === address) {
          kit.attempts.rememberConfirmed(stored, stored.confirmed, account);
        } else if (unsure) stored = { nonce: crypto.randomUUID() };
        else {
          kit.attempts.clearAttempt();
          stored = kit.attempts.readAttempt();
        }
      }
    }
    if (stored.unanswered) setNotice({ owner: stored.owner ?? null });
    // A fresh link beats a remembered confirmation (not a pending attempt).
    if (linked && stored.confirmed !== undefined && stored.pending === undefined) {
      kit.attempts.clearAttempt();
      stored = kit.attempts.readAttempt();
    }
    // A remembered confirmation that is not a whole one is no confirmation.
    if (
      stored.confirmed !== undefined &&
      !isCompleteConfirmation(stored.confirmed.bookings, stored.confirmed.submitted.items.length)
    ) {
      kit.attempts.clearAttempt();
      stored = kit.attempts.readAttempt();
    }
    setAttempt(stored);
    applyRebookWho();
    if (stored.confirmed !== undefined) {
      setConfirmed(stored.confirmed);
      return null;
    }
    if (stored.pending === undefined) {
      // Nothing owed an answer: the one moment a Vipps round trip gets its draft back.
      if (resuming) {
        const draft = kit.drafts.takeDraft();
        // A guest's draft is claimed by the login it waited for.
        if (draft === null) return null;
        const owner = draft.owner ?? null;
        if (owner === null || ownsRecord(owner, account)) restoreDraft(draft);
        else if (mayOwnRecord(owner, account)) {
          // A login cancelled over an expired session: the hour, still that
          // account's, with no name on the screen.
          lapsed.current = owner;
          restoreDraft(namelessDraft(draft));
        }
      }
      return null;
    }
    // The OLD attempt comes first, and the link waits for its answer.
    if (rebookLink.current !== null) {
      pendingStylist.current = null;
      dispatch({ type: 'startOver' });
    }
    setPendingAttempt(stored.pending);
    return send(stored.pending.submission, stored.pending.submitted, { replay: true });
  }

  /** The draft, kept current on every answer rather than written on the Vipps tap. */
  useEffect(() => {
    if (confirmed !== null || state.items.length === 0) {
      // A booked visit's chairs wait for nobody.
      if (confirmed !== null) awaitingIds.current = null;
      kit.drafts.clearDraft();
      return;
    }
    const owner = account ?? lapsed.current;
    kit.drafts.stashDraft({
      ...(owner === null ? {} : { owner }),
      // Nobody logged in — the session ran out under the gate — and a line
      // still naming a saved child: kept by its id ALONE. The login the draft
      // waits for decides: that parent's child is reseated by id, anybody
      // else gets a guest chair rather than the previous parent's child's name.
      // A chair still waiting for its child's parent (`awaitingIds`) keeps the id too.
      items: state.items.map((item, index) => {
        const line = draftItem(item, guardian === null);
        const waiting = awaitingIds.current?.get(state.people[index].key) ?? null;
        return { ...line, personId: line.personId ?? waiting };
      }),
      resourceId: state.resourceId,
      partyMode: state.partyMode,
      partyModeChosen: state.partyModeChosen === true,
      ...(state.seatResourceIds
        ? { seatResourceIds: state.people.map((p) => state.seatResourceIds?.[p.key] ?? null) }
        : {}),
      startTs: state.startTs,
      resolvedResourceId: state.resolvedResourceId,
      partyResourceIds: state.partyResourceIds,
    });
  }, [
    kit,
    confirmed,
    guardian,
    account,
    state.items,
    state.people,
    state.resourceId,
    state.partyMode,
    state.partyModeChosen,
    state.seatResourceIds,
    state.startTs,
    state.resolvedResourceId,
    state.partyResourceIds,
  ]);

  /**
   * The fields a logged-in parent's profile wrote, by value, for as long as it
   * still owns them — and only those: a field the visitor filled or changed is
   * never in here, whoever logs in next.
   */
  const guardianFilled = useRef<{ email: string; owns: ProfileOwned } | null>(null);
  /** A live mirror of the contact fields, for the prefill below. */
  const latestContact = useRef(state.contact);
  useEffect(() => {
    latestContact.current = state.contact;
    // A field that ever differs from what the profile wrote is the visitor's
    // from then on — typed back to the same value included — so neither a
    // switch nor an unreadable login below takes it.
    const owns = guardianFilled.current?.owns;
    if (owns === undefined) return;
    for (const field of CONTACT_FIELDS) {
      if (field in owns && state.contact[field] !== owns[field]) delete owns[field];
    }
  });

  /**
   * The logged-in parent's details into the fields — once per parent. A field
   * the previous parent's profile still owns is theirs to replace: with this
   * parent's value, or emptied when this profile has none (a shared device
   * must not keep the last account's phone). A blank field is filled. A field
   * the visitor owns is never touched, and stays theirs.
   */
  useEffect(() => {
    const contact = latestContact.current;
    const previous = guardianFilled.current?.owns ?? {};
    if (guardian === null) {
      // A login with no readable profile is somebody else until shown
      // otherwise: what the previous parent's profile wrote goes, and what
      // the visitor typed stays. (No login at all — the session ran out —
      // keeps the fields for the same parent's next login.)
      if (signedIn === null || guardianFilled.current === null) return;
      guardianFilled.current = null;
      for (const field of CONTACT_FIELDS) {
        if (field in previous) dispatch({ type: 'setContact', field, value: '' });
      }
      return;
    }
    if (guardianFilled.current?.email === guardian.email) return;
    const profile = {
      name: [guardian.firstName, guardian.lastName].filter(Boolean).join(' ').trim(),
      phone: guardian.phone === null ? '' : phone.nationalDigits(guardian.phone),
      email: guardian.email,
    };
    const owns: ProfileOwned = {};
    guardianFilled.current = { email: guardian.email, owns };

    for (const field of CONTACT_FIELDS) {
      const value = profile[field];
      const theirs = field in previous;
      if (!theirs && contact[field].trim() !== '') continue;
      if (value !== '') owns[field] = value;
      if (value !== '' || theirs) dispatch({ type: 'setContact', field, value });
    }
  }, [guardian, signedIn, phone]);

  // One entry per distinct VISIT, not per service: a person having cut and wash
  // is one question to the engine (one stylist, back to back), and the cut's
  // own list would offer somebody who cannot wash.
  const basketVisits = useMemo(() => slotKeysFor(state.items), [state.items]);
  // A string, so an effect keyed on it does not refetch on every keystroke.
  // `|` between visits, as `+` is already inside one.
  const basketKey = basketVisits.join('|');
  const primaryServiceId = state.items[0]?.service.id ?? null;
  /**
   * The first person's whole visit, by key — what the stylists' «neste ledige»
   * and the business's hours are asked for. Equal to `primaryServiceId` for a
   * one-service visit, so the seed (keyed by service id, and only ever for one
   * service) answers exactly the visits it can, and a visit with extras is
   * fetched instead of being read off its first service's openings.
   */
  const primaryVisit = state.items[0] ? visitKey(state.items[0]) : null;

  const nextAvailableTs = useMemo<Record<string, number>>(() => {
    if (primaryVisit === null) return {};
    const seeded = seededNextAvailable[primaryVisit];
    if (seeded) return seeded;
    return fetchedNextAvailable?.key === primaryVisit ? fetchedNextAvailable.times : {};
  }, [primaryVisit, seededNextAvailable, fetchedNextAvailable]);

  const missingKey = basketVisits
    .filter((key) => !(key in slots) || readUntil(key) < toTs)
    .join('|');
  /** Bumped to ask for the openings again after a failure. */
  const [slotsAttempt, setSlotsAttempt] = useState(0);
  /**
   * The last read that failed, for the monitoring tap (`onEvent`). Every
   * failure here used to be swallowed into a card: the visitor saw «Vi får
   * ikke hentet ledige tider», and nobody else ever learnt that they had.
   */
  const [readErrors, setReadErrors] = useState<readonly BookingReadError[]>([]);
  // A queue, not a last-error slot: two visits failing in one batch are two
  // updates React may render as one, and the second must still be reported.
  const noteReadError = useCallback((endpoint: BookingReadEndpoint, error: unknown) => {
    setReadErrors((previous) => {
      const seq = (previous[previous.length - 1]?.seq ?? 0) + 1;
      const next = { endpoint, status: error instanceof ReadFailure ? error.status : null, seq };
      return [...previous.slice(-(READ_ERRORS_KEPT - 1)), next];
    });
  }, []);
  const api = config.paths.api;
  const chunkMs = maxAdvanceDays === undefined ? toTs - fromTs : 31 * 86_400_000;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `slotsAttempt` is the retry trigger.
  useEffect(() => {
    setSlotsFailed(false);
    if (missingKey === '') return;
    const wanted = missingKey.split('|');
    const reads = slotsRead.current;
    let cancelled = false;

    (async () => {
      // Settled one by one: a party of three whose third visit failed keeps the
      // two answers it has, and the retry asks only for the one still missing.
      const settled = await Promise.allSettled(
        wanted.map(async (key) => {
          // Only selected visits are read beyond the bounded server prefetch.
          // Serial chunks keep one visitor from fanning out a year's work at once.
          let fetchedSlots = slotsRead.current[key]?.slots ?? [];
          const readFrom = readUntil(key);
          for (let start = readFrom; start < toTs && !cancelled; start += chunkMs) {
            const end = Math.min(toTs, start + chunkMs);
            const response = await fetch(`${api}/availability?${windowQuery(key, start, end)}`);
            if (!response.ok) throw new ReadFailure('availability', response.status);
            const body = (await response.json()) as { slots?: BookingSlotDto[] };
            // Openings dropped since (a taken slot, a new start) must not come
            // back, and the cleanup below only runs after the next render.
            if (cancelled || slotsRead.current !== reads) return;
            const answered = [...fetchedSlots, ...(body.slots ?? [])];
            fetchedSlots = answered;
            // Publish only the answered range; a later failure keeps these openings.
            reads[key] = { through: end, slots: answered };
            setSlots((previous) => ({ ...previous, [key]: answered }));
          }
        })
      );
      if (cancelled) return;
      // Each failed visit is reported without discarding its answered prefix.
      for (const result of settled) {
        if (result.status === 'rejected') noteReadError('availability', result.reason);
      }
      if (settled.some((result) => result.status === 'rejected')) setSlotsFailed(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [api, missingKey, fromTs, toTs, slotsAttempt, noteReadError, chunkMs]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `slotsAttempt` is the retry trigger.
  useEffect(() => {
    if (primaryVisit === null) return;
    if (primaryVisit in seededNextAvailable) return;
    let cancelled = false;

    (async () => {
      const initial = usablePrefetch?.nextAvailable?.[primaryVisit];
      let times = initial ?? {};
      setFetchedNextAvailable({ key: primaryVisit, times, complete: false });
      try {
        const readFrom = initial !== undefined ? prefetchToTs : fromTs;
        for (let start = readFrom; start < toTs; start += chunkMs) {
          const response = await fetch(
            `${api}/resources?${windowQuery(primaryVisit, start, Math.min(toTs, start + chunkMs))}`
          );
          if (!response.ok) throw new ReadFailure('resources', response.status);
          const body = (await response.json()) as {
            resources?: BookingResourceDto[];
            nextAvailableTs?: Record<string, number>;
            nextAvailableFailed?: boolean;
          };
          if (cancelled) return;
          setResources(body.resources ?? []);
          setResourcesKnown(true);
          if (body.nextAvailableFailed) throw new ReadFailure('resources', 502);
          // Earlier answers win, and remain visible if a later chunk fails.
          times = { ...body.nextAvailableTs, ...times };
          setFetchedNextAvailable({ key: primaryVisit, times, complete: start + chunkMs >= toTs });
        }
      } catch (error) {
        // Keep known openings and the stylist list when the tail cannot be read.
        if (!cancelled) {
          noteReadError('resources', error);
          setResourcesKnown(true);
          setFetchedNextAvailable({
            key: primaryVisit,
            times,
            complete: maxAdvanceDays === undefined,
            failed: maxAdvanceDays !== undefined,
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    api,
    primaryVisit,
    fromTs,
    toTs,
    seededNextAvailable,
    maxAdvanceDays,
    slotsAttempt,
    noteReadError,
    usablePrefetch,
    prefetchToTs,
    chunkMs,
  ]);

  /**
   * The stylist half of a «book again» link, once a list for its service has
   * landed. Compared by VISIT: the link named one service, and a visitor who
   * has since added a wash to it is asking a different question — the list now
   * in hand answers the longer visit, not the one the link vouched for.
   */
  useEffect(() => {
    const pending = pendingStylist.current;
    if (pending && primaryVisit !== null && primaryVisit !== pending.serviceId) {
      pendingStylist.current = null;
      return;
    }
    if (!canFinishStylist(pending, resources, primaryVisit)) return;
    pendingStylist.current = null;
    dispatch({
      type: 'prefill',
      prefill: pending,
      catalogue: prefillCatalogue(services, resources),
    });
  }, [resources, primaryVisit, services]);

  /** A party link's stylist, once the family has its services and is on step 3. */
  useEffect(() => {
    const wanted = partyStylist.current;
    if (wanted === null || state.step !== 'when' || primaryServiceId === null) return;
    if (resources.length === 0) return;
    partyStylist.current = null;
    dispatch({
      type: 'prefill',
      prefill: { serviceId: primaryServiceId, resourceId: wanted },
      catalogue: prefillCatalogue(services, resources),
    });
  }, [state.step, primaryServiceId, resources, services]);

  /** A restored slot whose stylist has left the roster, dropped before it is submitted. */
  useEffect(() => {
    const restored = restoredStylists.current;
    if (restored === null || resources.length === 0 || primaryServiceId === null) return;
    restoredStylists.current = null;
    const known = new Set(resources.map((resource) => resource.id));
    if (restored.every((id) => known.has(id))) return;
    dispatch({ type: 'pickResource', resourceId: null });
  }, [resources, primaryServiceId]);

  /**
   * The open dates over the window, for the first person's VISIT (cutoffs are
   * per service, and `visitTailMinutes` assumes the answer was for item 0's
   * whole visit — see the machine).
   *
   * The seed is the SALON's week, which is what «first available» draws. A named
   * stylist works a different week, so their hours are fetched with `resource_id`
   * and the seed is not allowed to answer for them — a seeded salon week would
   * otherwise paint every open day as theirs.
   */
  const [fetchedSchedule, setFetchedSchedule] = useState<{
    key: string;
    days: BookingDayDto[];
    through: number;
  } | null>(null);
  const scheduleProgress = useRef(new Map<string, { days: BookingDayDto[]; through: number }>());
  const [scheduleFailedFor, setScheduleFailedFor] = useState<string | null>(null);
  // The visit, plus the stylist when one is named. The two answers must not
  // share a key: a late salon response must not land on a stylist's calendar.
  const scheduleKey =
    primaryVisit === null
      ? null
      : state.resourceId === null
        ? primaryVisit
        : `${primaryVisit}#${state.resourceId}`;

  // `null`, not `[]`, until this service's hours are in hand: «we do not know».
  // A named stylist's own week replaces the salon's when it arrives. Until then
  // the salon answer stays, so the time step does not unmount mid-tap. A failed
  // read is not «still waiting»: their hours are unknown, and the salon week
  // must not stay on screen as theirs.
  const openDays = useMemo<BookingDayDto[] | null>(() => {
    if (primaryVisit === null || scheduleKey === null) return null;
    if (fetchedSchedule?.key === scheduleKey) return fetchedSchedule.days;
    if (state.resourceId === null) {
      return seededSchedule[primaryVisit] ?? null;
    }
    if (scheduleFailedFor === scheduleKey) return null;
    return (
      seededSchedule[primaryVisit] ??
      (fetchedSchedule?.key === primaryVisit ? fetchedSchedule.days : null)
    );
  }, [
    primaryVisit,
    state.resourceId,
    scheduleKey,
    seededSchedule,
    fetchedSchedule,
    scheduleFailedFor,
  ]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `slotsAttempt` is the retry trigger.
  useEffect(() => {
    if (primaryVisit === null || scheduleKey === null) return;
    // The seed already answers «first available». A named stylist always asks.
    if (seedCoversWindow && state.resourceId === null && primaryVisit in seededSchedule) return;
    let cancelled = false;
    const key = scheduleKey;
    const resourceId = state.resourceId;
    // A new read is not the previous failure. Leaving that flag set would settle
    // the retry before it has answered.
    setScheduleFailedFor((current) => (current === key ? null : current));

    (async () => {
      try {
        const progress =
          maxAdvanceDays === undefined ? undefined : scheduleProgress.current.get(key);
        // Switching back to a fully loaded stylist must publish its cached hours,
        // even though there is no unread tail and the loop below will not run.
        if (progress) setFetchedSchedule({ key, ...progress });
        const initial =
          progress?.days ??
          (resourceId === null ? usablePrefetch?.schedules?.[primaryVisit] : undefined);
        const readFrom = progress?.through ?? (initial !== undefined ? prefetchToTs : fromTs);
        const days = [...(initial ?? [])];
        for (let start = readFrom; start < toTs; start += chunkMs) {
          const response = await fetch(
            `${api}/schedule?${windowQuery(primaryVisit, start, Math.min(toTs, start + chunkMs), resourceId)}`
          );
          if (!response.ok) throw new ReadFailure('schedule', response.status);
          const body = (await response.json()) as { days?: BookingDayDto[] };
          if (cancelled) return;
          days.push(...(body.days ?? []));
          // A UTC boundary may touch the same local day on both sides of DST.
          const progress = {
            days: [...new Map(days.map((day) => [day.dayKey, day])).values()],
            through: Math.min(toTs, start + chunkMs),
          };
          scheduleProgress.current.set(key, progress);
          setFetchedSchedule({ key, ...progress });
        }
      } catch (error) {
        // Left `null`: the hours are unknown, which is not the same as «closed».
        // Keyed like the success, so one stylist's failure does not settle the next.
        if (!cancelled) {
          noteReadError('schedule', error);
          setScheduleFailedFor(key);
          // The previous success for this stylist is stale once this read failed.
          if (maxAdvanceDays === undefined)
            setFetchedSchedule((current) => (current?.key === key ? null : current));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    api,
    primaryVisit,
    fromTs,
    toTs,
    seededSchedule,
    state.resourceId,
    scheduleKey,
    seedCoversWindow,
    maxAdvanceDays,
    slotsAttempt,
    noteReadError,
    usablePrefetch,
    prefetchToTs,
    chunkMs,
  ]);

  /**
   * «Prøv igjen»: ask for the openings, the stylists and the hours again.
   *
   * The seed's stylists and hours are answers too, so a retry asks them again
   * rather than trusting the page's copy of them. A page left open past
   * midnight also starts a fresh window from now — a retry that resent the
   * same request would get the same answer, and yesterday's window would
   * offer hours that are gone and stop a day short — dropping every opening
   * with it, since they describe the old window.
   */
  const refresh = useCallback(() => {
    const now = Date.now();
    setSeededNextAvailable({});
    if (maxAdvanceDays === undefined) setSeedRetired(true);
    // A retry asks the hours again: a stylist whose hours finished loading
    // would otherwise republish them from the cache. A partly read stylist
    // keeps its progress, so the retry resumes at the unread tail. The hours
    // on screen go with the cache, or a failed reread would still show them.
    const reread = new Set<string>();
    for (const [key, progress] of scheduleProgress.current)
      if (progress.through >= toTs) {
        scheduleProgress.current.delete(key);
        reread.add(key);
      }
    setFetchedSchedule((current) => (current && reread.has(current.key) ? null : current));
    if (clock.dayKey(now) !== clock.dayKey(fromTs)) {
      setSeedRetired(true);
      slotsRead.current = {};
      scheduleProgress.current.clear();
      setSlots({});
      // The stylists are asked again for the new window; until they answer the
      // step shows them loading rather than yesterday's list as current.
      setResourcesKnown(false);
      setFetchedNextAvailable(null);
      setFetchedSchedule(null);
      setFromTs(now);
    }
    setSlotsAttempt((n) => n + 1);
  }, [clock, fromTs, toTs, maxAdvanceDays]);

  /** A stylist's display name for an id; `''` from Medal reads as none. */
  const resolveStylistName = useMemo(
    () => (resourceId: string) => {
      const name = resources.find((resource) => resource.id === resourceId)?.name;
      return name ? stylistDisplayName(name) || null : null;
    },
    [resources]
  );
  const chosenStylistName = state.resourceId === null ? null : resolveStylistName(state.resourceId);
  const chosenStylistServiceIds = serviceIdsOf(resources, state.resourceId);

  /**
   * A NAMED stylist restored before the list landed who turns out not to cover
   * this basket: «first available» instead, and said so — only on step 3, and
   * only against a list that actually arrived.
   */
  const [stylistNotice, setStylistNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!resourcesKnown || resources.length === 0) return;
    if (state.step !== 'when' || state.resourceId === null) return;
    const chosen = resources.find((resource) => resource.id === state.resourceId);
    // Every service of every visit: a stylist who cuts but does not wash cannot
    // take the person having both.
    const covers =
      chosen !== undefined &&
      state.items.every((item) =>
        visitServicesOf(item).every((service) => chosen.serviceIds.includes(service.id))
      );
    if (covers) return;
    dispatch({ type: 'pickResource', resourceId: null });
    setStylistNotice(labelText(labels['wizard.stylistGone']));
  }, [labels, resourcesKnown, resources, state.step, state.resourceId, state.items]);

  /**
   * The same for «who cuts whom»: a person's own stylist who has left the
   * roster, or no longer does that person's visit (a draft restored after a
   * Vipps round trip), would leave the seat with nobody to seat it and the
   * family with no times at all. Released to anyone, and said so.
   */
  useEffect(() => {
    if (!resourcesKnown || resources.length === 0 || state.step !== 'when') return;
    const wishes = state.seatResourceIds;
    if (wishes === undefined) return;
    let released = false;
    state.people.forEach((person, index) => {
      const wish = wishes[person.key];
      const item = state.items[index];
      if (wish === undefined || item === undefined) return;
      const chosen = resources.find((resource) => resource.id === wish);
      const covers =
        chosen !== undefined &&
        visitServicesOf(item).every((service) => chosen.serviceIds.includes(service.id));
      if (covers) return;
      dispatch({ type: 'pickSeatResource', index, resourceId: null });
      released = true;
    });
    if (released) setStylistNotice(labelText(labels['wizard.stylistGone']));
  }, [
    labels,
    resourcesKnown,
    resources,
    state.step,
    state.seatResourceIds,
    state.people,
    state.items,
  ]);

  /** The open dates with the cutoffs pulled back to fit the WHOLE visit (the safe direction). */
  const openDaysForVisit = useMemo(() => {
    if (openDays === null) return null;
    const extraMs = wizard.visitTailMinutes(state.items, state.partyMode) * 60_000;
    if (extraMs <= 0) return openDays;
    return openDays.map((day) => ({
      ...day,
      lastStartTs: day.lastStartTs === null ? null : day.lastStartTs - extraMs,
    }));
  }, [wizard, openDays, state.items, state.partyMode]);

  const party = wizard.showsPartyMode(state);
  const haveEveryService = basketVisits.every((key) => key in slots);
  const scheduleSettled =
    openDays !== null || (scheduleKey !== null && scheduleFailedFor === scheduleKey);
  const scheduleThrough =
    fetchedSchedule?.key === scheduleKey
      ? fetchedSchedule.through
      : seedCoversWindow || openDays === null
        ? toTs
        : prefetchToTs;
  const readThrough = Math.min(
    toTs,
    scheduleThrough,
    ...basketVisits.map((key) => (key in slots ? readUntil(key) : fromTs))
  );
  // Only answered dates reach the calendar; unrequested dates cannot appear full.
  const visibleDays =
    maxAdvanceDays === undefined
      ? days
      : days.filter((day) => clock.dayStart(day, 1) <= readThrough);
  const nextAvailableLoading = party
    ? maxAdvanceDays !== undefined
      ? readThrough < toTs && !slotsFailed && scheduleFailedFor !== scheduleKey
      : !haveEveryService && !slotsFailed
    : primaryVisit !== null &&
      !(primaryVisit in seededNextAvailable) &&
      (fetchedNextAvailable?.key !== primaryVisit ||
        (!fetchedNextAvailable.complete && !fetchedNextAvailable.failed));

  /** The basket's openings, unfiltered — the parallel search needs two stylists. */
  const basketSlots: SlotsByService = useMemo(() => {
    const out: Record<string, readonly BookingSlotDto[]> = {};
    for (const id of basketKey === '' ? [] : basketKey.split('|')) out[id] = slots[id] ?? [];
    return out;
  }, [basketKey, slots]);

  const preferredSlots: SlotsByService = useMemo(() => {
    const preferred = state.resourceId;
    if (preferred === null) return basketSlots;
    return Object.fromEntries(
      Object.entries(basketSlots).map(([id, list]) => [id, onlyResource(list, preferred)])
    );
  }, [basketSlots, state.resourceId]);

  const partyNextAvailableTs = useMemo<Record<string, number>>(
    () =>
      party && state.partyMode === 'sequential' && haveEveryService
        ? kit.partySlots.firstPartyStartPerResource(state.items, basketSlots)
        : {},
    [kit, party, state.partyMode, haveEveryService, state.items, basketSlots]
  );

  /** Each line's own stylist, in basket order, for a party seen at once. */
  const seatResourceIds = useMemo(
    () => state.people.map((person) => state.seatResourceIds?.[person.key] ?? null),
    [state.people, state.seatResourceIds]
  );
  const partySlots = useMemo(
    () =>
      party
        ? kit.partySlots.findPartySlots(
            state.items,
            preferredSlots,
            state.partyMode,
            seatResourceIds
          )
        : [],
    [kit, party, state.items, preferredSlots, state.partyMode, seatResourceIds]
  );

  /** The parallel visits, for the day with nothing back to back — over UNFILTERED slots. */
  const partyAlternatives = useMemo(
    () =>
      party && state.partyMode === 'sequential'
        ? kit.partySlots.findPartySlots(state.items, basketSlots, 'parallel', seatResourceIds)
        : [],
    [kit, party, state.items, basketSlots, state.partyMode, seatResourceIds]
  );

  const singleSlots = useMemo(() => {
    if (party || primaryVisit === null) return [];
    const list = slots[primaryVisit] ?? [];
    return state.resourceId === null ? [...list] : onlyResource(list, state.resourceId);
  }, [party, primaryVisit, slots, state.resourceId]);

  /** Create a logged-in parent's new child through the site's portal route. */
  async function saveChild(child: {
    name: string;
    birthYear: number;
    birthMonth?: number;
    notes?: string;
  }): Promise<{ ok: true; child: BookingFamilyMember } | { ok: false; message: string }> {
    const copy: Record<string, string> = {
      invalid: labelText(labels['wizard.addChild.invalid']),
      session: labelText(labels['wizard.addChild.session']),
      throttled: labelText(labels['wizard.addChild.throttled']),
    };
    const unreachable = labelText(labels['wizard.addChild.unreachable']);
    try {
      const response = await fetch(`${config.paths.portalApi}/persons`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(child),
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        child?: BookingFamilyMember;
        reason?: string;
        message?: string;
      } | null;
      if (body?.ok === true && body.child) return { ok: true, child: body.child };
      return { ok: false, message: body?.message ?? copy[body?.reason ?? ''] ?? unreachable };
    } catch {
      return { ok: false, message: unreachable };
    }
  }

  /**
   * Step 1's «+ add child». A logged-in parent's child is created first and
   * ticked once it exists; a guest's lives in this booking.
   */
  async function addChild(child: {
    name: string;
    birthYear: number;
    birthMonth?: number;
    notes?: string;
  }): Promise<{ ok: true } | { ok: false; message: string }> {
    const named = state.people.filter((person) => person.key.startsWith('new:'));
    const seated = guardian === null ? named : state.people;
    if (seated.length >= wizard.maxPeople) {
      return { ok: false, message: fill(labels['who.family.limit'], { max: wizard.maxPeople }) };
    }
    if (guardian === null) {
      // Out of the sheet's transition first: seated inside it, the child would
      // land a render AFTER the sheet that added them has closed.
      await Promise.resolve();
      const person: WizardPerson = {
        key: `new:${Date.now()}:${named.length}`,
        name: child.name,
        birthYear: child.birthYear,
        ...(child.birthMonth === undefined ? {} : { birthMonth: child.birthMonth }),
      };
      // A named child replaces the count chips.
      dispatch({ type: 'choosePeople', people: [...named, person], advance: false });
      return { ok: true };
    }
    const saved = await saveChild(child);
    if (!saved.ok) return saved;
    setAddedChildren((current) => [...current, saved.child]);
    // Against the party as it is NOW, placed after every child the list holds.
    // A guardian is known here, so `family` is their list.
    const known = family as BookingFamilyMember[];
    dispatch({ type: 'addPerson', person: personForChild(saved.child, known.length) });
    return { ok: true };
  }

  async function submit(submission: BookingSubmission) {
    // An unresolved attempt is resent VERBATIM: the key hashes nonce AND body.
    if (pendingAttempt !== null) {
      await send(pendingAttempt.submission, pendingAttempt.submitted, { pending: true });
      return;
    }
    // Read BEFORE the await: the card describes what left the browser.
    const resourceIds = wizard.itemResourceIds(state);
    const extended = withExtraServices(submission, state.items);
    const body =
      extended !== null && config.account.required
        ? withSessionPersons(extended, state.items)
        : extended;
    if (body === null) {
      dispatch({ type: 'submitFailed', error: 'invalidInput' });
      return;
    }
    // On the submission, not added in `send`: a resend carries what was stored.
    const googleReferral = readGoogleReferral();
    // For a body built here, the site's answer now is the gate: `null` sends
    // no click, whatever an earlier try carried. Otherwise one click per
    // attempt: after a lost session the body is built again under the SAME
    // nonce, to meet a booking the first try may have made, and Medal refuses
    // that key with another body — so it is the click the released try
    // carried (kept with its nonce), or none if it carried none.
    //
    // A submission still owed an answer never comes through here. It is sent
    // again exactly as stored (above, and the replay on load), click
    // included: it may already be a booking, and a changed body under its key
    // is refused, which on a replay clears the wizard with nothing to show
    // for the booking that exists.
    const asked = siteAdClick(options.adClick);
    const released = kit.attempts.readAttempt();
    // Another account's try: its key and what it carried are not this
    // visitor's, whose visit is one of its own.
    const same = released.nonce === body.submissionNonce;
    const theirs =
      same && !mayOwnRecord(released.owner ?? null, account)
        ? { nonce: crypto.randomUUID() }
        : undefined;
    const again = same && !theirs && released.adClick !== undefined;
    const adClick = asked !== null && again ? adClickOf(released.adClick) : asked;
    // The ad source has no consent to follow, so the released try's simply
    // stands: the same body under the same nonce. `adClick` is what marks a
    // released record, so one written before `adSource` existed (a deploy
    // between the refusal and the login) reads as a try that carried none.
    const adSource = again ? adSourceOf(released.adSource) : siteAdSource(options.adSource);
    // The language the visitor reads the page in, for their e-mails. The
    // released try's stands too, though they may have switched since.
    const locale = customerLocaleOf(again ? released.locale : config.locale);
    const consent = marketingConsent(config);
    const submitted: BookingSubmission = {
      ...body,
      ...(theirs && { submissionNonce: theirs.nonce }),
      ...(googleReferral === null ? {} : { googleReferral }),
      ...(adClick === null ? {} : { adClick }),
      ...(adSource === null ? {} : { adSource }),
      ...(locale === null ? {} : { locale }),
      // The wording on THIS page, whatever a released try showed: the box was
      // ticked here. Never part of the booking Medal Social is sent.
      ...(body.consentMarketing && consent ? { consentVersion: consent.version } : {}),
    };
    await send(
      submitted,
      {
        items: state.items,
        startTs: state.startTs ?? 0,
        partyMode: state.partyMode,
        resourceIds,
        stylistNames: resourceIds.map((id) => (id === null ? null : resolveStylistName(id))),
      },
      { attempt: theirs }
    );
  }

  /** The POST, and everything that can come back from it (also the replay's). */
  async function send(
    submission: BookingSubmission,
    submitted: SubmittedVisit,
    sendOptions?: { replay?: boolean; pending?: boolean; attempt?: BookingAttempt }
  ) {
    setSubmitting(true);
    const current = sendOptions?.attempt ?? attempt ?? kit.attempts.readAttempt();
    if (current !== attempt) setAttempt(current);
    // Written before the request leaves: the body must be there if the answer is not.
    kit.attempts.rememberPending(current, { submission, submitted }, account);
    setPendingAttempt({ submission, submitted });
    // Until a confirmation: a refusal can be the earlier visit holding the hour.
    const warned = kit.attempts.readAttempt().unanswered === true;
    const resent = sendOptions?.replay === true || sendOptions?.pending === true;
    if (!resent) rebookLink.current = null;
    try {
      const response = await fetch(`${api}/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...submission, window: { fromTs, toTs } }),
        ...(sendOptions?.replay === true ? { signal: timeoutSignal(REPLAY_TIMEOUT_MS) } : {}),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        bookings?: Array<{ id: string; manageToken?: string }>;
        freshSlots?: Record<string, BookingSlotDto[]>;
        freshSlotsToTs?: number;
      } | null;

      if (!response.ok) {
        // `upstreamError` is «we still do not know»: the attempt survives it.
        // So does a 429 on a resend: an earlier try may have booked. On a first
        // try nothing has, and the visitor may change it before the next.
        const limited = response.status === 429;
        const firstLimited = limited && !resent;
        const definite =
          firstLimited ||
          (!limited && payload?.error !== undefined && payload.error !== 'upstreamError');
        // `account.required` and the session gone: the login again, not an
        // error. Nothing else moves — the wizard keeps the hour, and «Bekreft»
        // turns back into the login over it.
        const sessionGone = payload?.error === 'accountRequired';
        if (definite) {
          // The session gone keeps the NONCE (and drops only the body): an
          // earlier try of this submission may have booked with its answer
          // lost, and the same parent's resend after the login — same nonce,
          // same visit — derives the same key and meets it rather than booking
          // twice. The body is not kept: whoever logs in next is asked again.
          if (sessionGone || firstLimited) {
            kit.attempts.releasePending(
              current,
              submission.adClick ?? null,
              submission.adSource ?? null,
              warned || resent,
              submission.locale ?? null
            );
          } else kit.attempts.clearAttempt(warned);
          setPendingAttempt(null);
        }
        // A RESUMED replay (or the resend of one while a link waits) has no
        // basket to rescue: a clean wizard, or the link it came by.
        const wasResumed =
          sendOptions?.replay === true ||
          (sendOptions?.pending === true && rebookLink.current !== null);
        if (sessionGone) {
          if (resent) setNotice({ owner: account });
          lapsed.current = account;
          setSignedIn(null);
          setArrivalExpired(true);
          setSessionLost(true);
          // Before the resumed reset below: the gate holds the slot, a clean
          // wizard would drop it. A replay or a resend of a pending attempt
          // sent a visit the machine need not hold (never hydrated; or the
          // parent stepped back and picked another hour while the attempt
          // waited, and «Bekreft» resent the old one verbatim), so the visit
          // it SENT is rebuilt under the gate — the one whose key a resend
          // after the login has to meet. Any other send is the machine's own.
          if (options.loginOffered !== false) {
            if (resent) rebuildSubmitted(submitted);
            return;
          }
        }
        if (wasResumed) {
          if (definite) {
            forgetChairs();
            dispatch({ type: 'startOver' });
            restartFromLink();
          } else dispatch({ type: 'submitFailed', error: 'upstreamError' });
          return;
        }
        if (sessionGone) {
          // Nowhere to log in again (no login actions): an error, not a dead «Bekreft».
          dispatch({ type: 'submitFailed', error: 'upstreamError' });
          return;
        }
        if (payload?.error === 'slotTaken') {
          if (!seedCoversWindow) setSeedRetired(true);
          // From the SUBMITTED visit: after a reload there is no live basket.
          setTakenSlotTs(submitted.startTs);
          // The cache goes too, or the time step reopens on the SAME chip:
          // replaced by the 409's live `freshSlots`, else evicted for a re-read.
          // By VISIT, as the server keys `freshSlots` and the wizard its cache.
          const lost = new Set(submitted.items.map((item) => visitKey(item)));
          // The missing visit key may not change while a tail is in flight.
          // Cancel that read before it can restore its pre-conflict snapshot.
          setSlotsAttempt((attempt) => attempt + 1);
          const freshTo =
            typeof payload?.freshSlotsToTs === 'number'
              ? Math.min(payload.freshSlotsToTs, toTs)
              : toTs;
          const fresh = freshTo > fromTs ? freshSlotsOf(payload?.freshSlots, lost) : {};
          const kept = { ...slotsRead.current };
          for (const key of lost) {
            if (key in fresh) kept[key] = { through: freshTo, slots: fresh[key] };
            else delete kept[key];
          }
          slotsRead.current = kept;
          setSlots((previous) => {
            const next = { ...previous };
            for (const key of lost) {
              if (key in fresh) next[key] = fresh[key];
              else delete next[key];
            }
            return next;
          });
          // «Next available» was read out of the same stale openings.
          const canSeed = resources.length > 0 && freshTo >= toTs;
          setSeededNextAvailable((previous) => ({
            ...Object.fromEntries(Object.entries(previous).filter(([id]) => !lost.has(id))),
            ...(canSeed
              ? Object.fromEntries(
                  Object.entries(fresh).map(([id, list]) => [id, firstOpeningPerResource(list)])
                )
              : {}),
          }));
          setFetchedNextAvailable((previous) =>
            previous !== null && lost.has(previous.key) ? null : previous
          );
          kit.attempts.clearAttempt(warned);
          dispatch({ type: 'slotTaken' });
          return;
        }
        dispatch({
          type: 'submitFailed',
          error: firstLimited ? 'conflict' : asSubmitFailure(payload?.error),
        });
        return;
      }

      const bookings = payload?.bookings ?? [];
      if (!isCompleteConfirmation(bookings, submitted.items.length)) {
        // A 201 with no booking in it is not a booking, and one short of the
        // basket is not a confirmation: the attempt stays pending.
        dispatch({ type: 'submitFailed', error: 'upstreamError' });
        return;
      }
      // Every token: each is returned in plaintext exactly once.
      const confirmedBookings = bookings.map((booking) => ({
        id: booking.id,
        manageHref: booking.manageToken ? kit.paths.managePath(booking.manageToken) : null,
      }));
      const tokens = bookings.map((booking) => booking.manageToken);
      const calendarPath = tokens.every((token): token is string => Boolean(token))
        ? kit.paths.calendarPath(tokens)
        : null;
      setConfirmed({
        bookings: confirmedBookings,
        submitted,
        calendarPath,
        email: submission.contact?.email?.trim() || null,
      });
      setNotice(null);
      // Kept, not cleared, so a refresh cannot take the manage links with it.
      kit.attempts.rememberConfirmed(
        current,
        {
          bookings: confirmedBookings,
          submitted,
          calendarPath,
          contact: accountMarker(submission.contact.email),
        },
        account
      );
      setPendingAttempt(null);
    } catch {
      dispatch({ type: 'submitFailed', error: 'upstreamError' });
    } finally {
      setSubmitting(false);
    }
  }

  /**
   * The visit a refused replay sent, back in the machine as a draft would be
   * — the hour on «Bekreft» — in place of the link that was waiting on it.
   */
  function rebuildSubmitted(submitted: SubmittedVisit, nameless = false) {
    rebookLink.current = null;
    const { items, resourceIds } = submitted;
    // Nobody is logged in now: a saved child goes back by id alone (`draftItem`).
    const draft: WizardDraft = {
      items: items.map((item) => draftItem(item, true)),
      resourceId: null,
      partyMode: submitted.partyMode,
      startTs: submitted.startTs,
      resolvedResourceId: resourceIds[0] ?? null,
      partyResourceIds:
        items.length > 1 && resourceIds.every((id) => id !== null)
          ? (resourceIds as string[])
          : null,
      savedAt: Date.now(),
    };
    restoreDraft(nameless ? namelessDraft(draft) : draft);
  }

  /** «Book again» on the confirmation: a clean wizard with a fresh attempt. */
  function startOver() {
    kit.attempts.clearAttempt();
    lapsed.current = null;
    setAttempt(kit.attempts.readAttempt());
    setPendingAttempt(null);
    // The openings were read before the booking just made: drop them.
    slotsRead.current = {};
    setSlotsAttempt((attempt) => attempt + 1);
    scheduleProgress.current.clear();
    setFetchedSchedule(null);
    setSlots({});
    setSeedRetired(true);
    setSlotsFailed(false);
    setConfirmed(null);
    setTakenSlotTs(null);
    forgetChairs();
    dispatch({ type: 'startOver' });
    if (!whoSkipped) {
      restartFromLink();
      return;
    }
    // `party.skipWhoStep`: the next visit is seated as the first one was, on the
    // service step — a guest's `?hvem=barn` / child-category link still one
    // child (there is no step to change it on), else the grown-up. A parent's
    // held link waits for the seat (`pendingService`); a guest's link is
    // folded in once the seat is there.
    const seat: WizardPerson =
      guardian !== null
        ? { key: SELF_KEY, adult: true }
        : deepLink.seat !== null && 'children' in deepLink.seat
          ? wizard.guestChild(1)
          : { key: 'adult', adult: true };
    if (guardian !== null) restartFromLink();
    dispatch({ type: 'choosePeople', people: [seat], advance: true });
    if (guardian === null) restartFromLink();
  }

  /** A new visit: no chair of the last one is kept or waits for its parent. */
  function forgetChairs() {
    setKeptSeats([]);
    awaitingIds.current = null;
  }

  /** A service tap on step 2 for a party of one — the first carries the link's stylist. */
  function pickService(service: BookingServiceDto) {
    const first = deepLinkPending.current && state.items.length === 0;
    deepLinkPending.current = false;
    if (first && deepLink.stylist && resources.length === 0) {
      pendingStylist.current = { serviceId: service.id, resourceId: deepLink.stylist };
    }
    if (!first) {
      dispatch({ type: 'pickService', service });
      return;
    }
    dispatch({
      type: 'prefill',
      prefill: { serviceId: service.id, resourceId: deepLink.stylist, party: null },
      catalogue: prefillCatalogue(services, resources),
    });
  }

  /** One family member's service on step 2. */
  function pickServiceFor(index: number, service: WizardService) {
    if (deepLinkPending.current) {
      deepLinkPending.current = false;
      partyStylist.current = deepLink.stylist;
    }
    dispatch({
      type: 'pickServiceFor',
      index,
      service,
      resourceServiceIds: chosenStylistServiceIds,
    });
  }

  /**
   * The multi-select card: person `index` gains `service`, or loses it if they
   * have it. Never moves the visitor — they say when their list is done with
   * `continueFromService`. The named stylist's services ride along as for
   * `pickServiceFor`, so a stylist who cannot do the longer visit is released.
   */
  function toggleServiceFor(index: number, service: WizardService) {
    if (deepLinkPending.current) {
      deepLinkPending.current = false;
      partyStylist.current = deepLink.stylist;
    }
    dispatch({
      type: 'toggleServiceFor',
      index,
      service,
      resourceServiceIds: chosenStylistServiceIds,
    });
  }

  /** «Neste» under a multi-select card: on to the hour once everybody has a service. */
  function continueFromService() {
    if (state.step !== 'service' || !wizard.canAdvance(state)) return;
    dispatch({ type: 'goToStep', step: 'when' });
  }

  function pickResource(resourceId: string | null) {
    setStylistNotice(null);
    dispatch({ type: 'pickResource', resourceId });
  }

  function pickSlot(slot: BookingSlotDto) {
    setTakenSlotTs(null);
    dispatch({ type: 'pickSlot', startTs: slot.startTs, resourceId: slot.resourceId });
  }

  /**
   * «Switch to Bo» on the recap or the panel: an explicit choice, so Bo
   * becomes the preference as well as the slot's stylist — no longer «first
   * available», and Bo's openings if the time has to be found again.
   */
  function swapStylist(resourceId: string) {
    // A swap is only offered for a timed visit, so there is a start to keep.
    const startTs = state.startTs as number;
    setStylistNotice(null);
    setTakenSlotTs(null);
    dispatch({ type: 'pickResource', resourceId });
    dispatch({ type: 'pickSlot', startTs, resourceId });
  }

  function pickPartySlot(slot: PartySlot) {
    setTakenSlotTs(null);
    dispatch({
      type: 'pickPartySlot',
      startTs: slot.startTs,
      resourceIds: slot.seats.map((seat) => seat.resourceId),
      // The slot's own mode: accepting the parallel offer changes both at once.
      mode: slot.mode,
    });
  }

  /** Who a parent seats on step 1; each new child starts on «same as last time». */
  function choosePeople(people: WizardPerson[], advance: boolean) {
    // A kept or waiting chair is that chair only while step 1 passes it through
    // as it is: one replaced — by a family child, or a count chip of the same
    // key — is somebody new.
    const stays = (key: string) =>
      people.includes(state.people.find((p) => p.key === key) as WizardPerson);
    setKeptSeats((current) => current.filter(stays));
    // Every chair replaced: a new visit, no longer the lapsed account's.
    if (!state.people.some((person) => stays(person.key))) lapsed.current = null;
    const waiting = [...(awaitingIds.current ?? [])].filter(([key]) => stays(key));
    awaitingIds.current = waiting.length > 0 ? new Map(waiting) : null;
    dispatch({
      type: 'choosePeople',
      people,
      advance,
      services: people.map((person) => suggestionFor(person)?.service ?? null),
    });
  }

  /** The step after this one, as «Next» means it. */
  function next() {
    const order = ['who', 'service', 'when', 'details'] as const;
    const following = order[order.indexOf(state.step) + 1];
    if (following) dispatch({ type: 'goToStep', step: following });
  }

  const action = (value: WizardAction) => dispatch(value);

  return {
    kit,
    state,
    dispatch: action,
    /**
     * The parent: who arrived (`null` once the create route said the session
     * ran out), who logged in from the sheet, the merged answer, and whether
     * anybody is logged in at all (a good code whose profile read failed is).
     */
    login: {
      arrivedAs: arrivedAsNow,
      signedIn,
      guardian,
      loggedIn: signedIn !== null || arrivedAsNow !== null,
      /** `/create` said the session ran out, and no login has happened since. */
      sessionLost,
      signIn: (who: BookingGuardian | null) => {
        reseatFor(who);
        setSessionLost(false);
        setSignedIn({ guardian: who });
      },
      vippsConfirm,
      resumePath: vippsResumePath,
    },
    people: {
      family,
      /** `party.skipWhoStep` applies: there is no «who» step to show. */
      whoSkipped,
      ageDayKey,
      personAge,
      suggestionFor,
      choosePeople,
      addChild,
    },
    catalogue: {
      services,
      resources,
      resourcesKnown,
      resolveStylistName,
      chosenStylistName,
      stylistNotice,
      deepLinkCategory: deepLink.category,
    },
    slots: {
      fromTs,
      toTs,
      days: haveEveryService ? visibleDays : days,
      loadingMore:
        haveEveryService && readThrough < toTs && !slotsFailed && scheduleFailedFor !== scheduleKey,
      single: singleSlots,
      party: partySlots,
      alternatives: partyAlternatives,
      failed:
        slotsFailed ||
        (fetchedNextAvailable?.key === primaryVisit && fetchedNextAvailable.failed === true) ||
        (maxAdvanceDays !== undefined && scheduleKey !== null && scheduleFailedFor === scheduleKey),
      ready: haveEveryService && scheduleSettled && visibleDays.length > 0,
      takenSlotTs,
      nextAvailableTs: party ? partyNextAvailableTs : nextAvailableTs,
      nextAvailableLoading,
    },
    schedule: { openDays: openDaysForVisit, settled: scheduleSettled },
    derived: {
      canAdvance: wizard.canAdvance(state),
      party,
      total: wizard.totalPriceOre(state.items, state.startTs),
      summary: wizard.summaryLine(state, resolveStylistName),
      summaryParts: wizard.summaryParts(state, resolveStylistName),
      panelParts: wizard.panelParts(state),
      visitEnd:
        state.startTs === null
          ? null
          : wizard.visitEndTs(state.items, state.startTs, state.partyMode),
    },
    pickService,
    pickServiceFor,
    toggleServiceFor,
    continueFromService,
    pickResource,
    pickSlot,
    swapStylist,
    pickPartySlot,
    next,
    submit,
    submitting,
    submissionNonce,
    confirmed,
    startOver,
    refresh,
    /** The recent reads that failed, oldest first (`onEvent`'s `read_error`). */
    readErrors,
    restore: {
      hydrated,
      restoring,
      target: restoreTarget,
      visit: restoreVisit,
      guests: restoreGuests,
      shape: restoreShape,
      linked,
      resuming,
      /** A visit from before the login changed may be booked: say so. */
      unanswered: notice !== null && mayOwnRecord(notice.owner, account),
      dismissUnanswered: () => {
        kit.attempts.dismissUnanswered();
        setNotice(null);
      },
    },
  };
}

export type BookingController = ReturnType<typeof useBooking>;
