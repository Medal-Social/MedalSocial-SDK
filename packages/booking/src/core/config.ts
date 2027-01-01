/**
 * What a site tells the booking package about itself.
 *
 * `BookingConfig` is CLIENT-SAFE by construction: it is serialised into the
 * page as a prop, so it never holds a key, a session secret or a cache handle.
 * Those live in `BookingServerOptions`, which only `/next` knows (P4).
 *
 * The package reads no environment variable and no CMS. A site resolves its
 * own switches (a handoff URL, whether accounts are on, the contact block) and
 * passes the answers in.
 *
 * Every field but `timeZone` has a default. `resolveBookingConfig` fills them,
 * validates the whole object with zod and freezes it, so a config that reached
 * a factory is one that passed.
 */

import { z } from 'zod';
import type { BookingLabels } from './labels';
import { MAX_RANGE_DAYS } from './range';

/** A service group, in display order. Medal's free-string `category` maps onto `key`. */
export interface BookingCategory {
  key: string;
  /** Who the group is for. `child` is the kids' path: guest children, `?antall=`, the held link service. */
  audience: 'child' | 'adult' | 'any';
  /**
   * For a child's group: which adult group a service «grows up» into once the
   * child has outgrown the kids' menu. A plain key maps every service in the
   * group; a list maps by a word in the service name, first match wins
   * (`{ nameIncludes: 'gutt', category: 'herre' }`). Case-insensitive.
   */
  adultEquivalent?: string | ReadonlyArray<{ nameIncludes: string; category: string }>;
}

/** A named part of the day on the business's clock, in local hours `[from, to)`. */
export interface BookingDaypart {
  key: string;
  from: number;
  to: number;
}

export interface BookingConfig {
  /** IANA zone the business keeps its hours in. Required. */
  timeZone: string;
  /** BCP-47, for every `Intl` formatter and the label pack. */
  locale: string;
  /** ISO 4217. Amounts stay in minor units (øre, pence) on the wire. */
  currency: string;
  /**
   * How a price is written. `'unit'` — the default — is «699 kr» (Norwegian
   * kroner) or `Intl`'s currency format. `'dash'` is the shop-window «699,-»
   * («1 860,-»), for a site that prints its prices that way everywhere else;
   * whole kroner only, so it applies to NOK in a Norwegian locale and falls
   * back to `'unit'` for any other currency.
   */
  priceFormat?: 'unit' | 'dash';
  /** `NO` is the only strict rule set in 0.x; every other country is `loose`. */
  phone: { country: string; validate: 'strict' | 'loose' };
  /** URLs this site serves. */
  paths: {
    booking: string;
    /** Prefix of the manage page; the token is the next segment. */
    manage: string;
    /** `null` = no customer portal. */
    portal: string | null;
    portalLogin: string;
    api: string;
    portalApi: string;
    avatar: string;
  };
  /**
   * The query keys a link may carry into the booking page.
   *
   * `category`, `service`, `stylist`, `party` and `who` are the marketing
   * deep-link keys; `rebookService` / `rebookStylist` are the portal's «book
   * again» link, read by the wizard's own prefill; `resume` marks a return
   * from an external login; `time` is reserved for a pre-picked start.
   */
  query: {
    category: string;
    service: string;
    stylist: string;
    party: string;
    who: string;
    time: string;
    resume: string;
    rebookService: string;
    rebookStylist: string;
  };
  /** The values `query.who` accepts. */
  whoValues: { child: string; adult: string };
  /** Service groups, in display order. */
  categories: BookingCategory[];
  /** Where an unknown Medal category lands. Must be one of `categories`. */
  fallbackCategory: string;
  /** Step 1's rules. */
  party: {
    maxPeople: number;
    allowParallel: boolean;
    askWhoFirst: boolean;
    /**
     * How many services one person may book as a single visit (1–4; Medal's
     * cap is 4). `1` — the default — is the one-tap service step: a tap
     * answers it. Above `1`, `<BookingWizard>` draws the multi-select step:
     * each person ticks up to this many, done back to back as one visit.
     */
    maxServicesPerPerson: number;
    /**
     * A party with a grown-up in it starts «Samtidig» (`partyMode:
     * 'parallel'`): the child in one chair, the parent in the next, done
     * together. Only until the parent picks a mode, or a stylist link names
     * one stylist (one stylist cannot cut two people at once). Needs
     * `allowParallel`. Off by default: everyone else keeps «Rett etter
     * hverandre».
     */
    adultTogether: boolean;
    /**
     * With `screens.guestParty`: a guest's step 1 starts with nobody instead
     * of one child, and the child stepper goes down to 0 — for a salon where a
     * grown-up booking for themselves is as common as a child. «Next» waits
     * for an answer. Off by default.
     */
    guestStartEmpty: boolean;
    /**
     * One customer per booking (`maxPeople: 1`, which it requires): no «who»
     * step. A guest starts on the service step seated as one grown-up (a
     * `?hvem=barn` link still seats a child), a logged-in parent with nobody
     * saved as themselves, and «book another» starts the same way. The
     * header, the crumbs and the desktop panel leave «who» out, so the first
     * step's back is the browser's. A logged-in parent with saved people is
     * still asked who the visit is for — that question has an answer. Off by
     * default.
     */
    skipWhoStep?: boolean;
  };
  /** The bookable window and the page's prefetch. */
  window: {
    rangeDays: number;
    followPolicy?: boolean;
    prefetchLimit: number;
    prefetchCategory: string | null;
  };
  /** Named day parts for the time step, contiguous from 0 to 24. */
  dayparts: BookingDaypart[];
  /** Set = the booking path hands off (307) to this URL instead of rendering. */
  handoffUrl: string | null;
  /**
   * The business's own contact, for «call us» and the unavailable screen.
   * `mapsUrl` is the directions link (`screens.bookedHero`); `null` derives a
   * map search for `address`.
   */
  contact: { phone: string | null; address: string | null; name: string; mapsUrl: string | null };
  /**
   * The booking rules a visitor is told about. `freeChangeHours`: a change or
   * cancellation is free until this many hours before the start (the booked
   * screen and the desktop panel say so); `null` says nothing.
   */
  policy: { freeChangeHours: number | null };
  portal: {
    enabled: boolean;
    methods: Array<'email_code' | 'vipps'>;
    /** The session cookie. */
    cookieName: string;
    /** Where a login that left the site (Vipps) returns to; read once. */
    nextCookieName: string;
    /** Must be `__Host-`-prefixed: Secure, `Path=/`, no `Domain`. */
    vippsBindingCookieName: string;
    vippsLinkCookieName: string;
    /**
     * Where a finished login may send the visitor. `exact` matches the
     * pathname only (the booking page, so a deeper manage URL never
     * qualifies); `prefixes` matches anything below.
     */
    returnPaths: { exact: string[]; prefixes: string[] };
  };
  /**
   * Booking only for a logged-in parent: the details step becomes the login
   * until there is a session, and `/create` refuses without one.
   */
  account: { required: boolean };
  /**
   * The details step's own rules. `emailRequired`: a booking needs an e-mail
   * address, for a business that sends its confirmation and reminder by e-mail
   * only — the form refuses a blank one (`details.email.required`) and
   * `/create` answers 400 `invalidInput` without a valid one. Default `false`:
   * the address is optional.
   */
  details: { emailRequired: boolean };
  /**
   * Opt-in screen features, all off by default so a site's wizard only
   * changes when it asks:
   * - `recap` — the details step opens with what is being booked (day, hours,
   *   who, stylist, total, «edit», and a swap to another stylist free at the
   *   same minute when «first available» picked one).
   * - `soonest` — the time step leads with the earliest free starts.
   * - `dayFullness` — each day chip shows how much room the day has.
   * - `summaryDetail` — the sticky bar's time and price on a second line.
   * - `hideDisabledNext` — the bar's «next» only while it does something.
   * - `disabledNext` — on the multi-select service step, «next» is drawn
   *   disabled until every seated person has a service.
   * - `firstAvailableFaces` — «first available» drawn as the qualified
   *   stylists' faces.
   * - `stylistEdgeFade` — the phone stylist row fades at its edge.
   * - `guestParty` — a guest picks a number of children and «me too» instead
   *   of the chips, so a parent and child book together without an account.
   * - `childMenuFirst` — a child's service list leads with the children's and
   *   anyone's groups; the grown-ups' groups move below the «usually not for
   *   this age» divider, still one tap away.
   * - `wideLayouts` — the stylist step keeps its row of faces at every width
   *   (the chosen stylist's bio under it), and the time step goes
   *   `layout="adaptive"`: days beside the times on an iPad, the whole week as
   *   a grid of times on a desktop. Needs the `time.week.*` labels.
   * - `seatStylists` — a family seen at once can ask for a stylist per person
   *   («who cuts whom»); the rest are seated with anyone free at that minute.
   * - `adultStepper` — with `guestParty`, «adult» is a number beside
   *   «children» (two grown-ups in one booking) rather than one check row.
   * - `compactHeader` — the header is one line of crumbs that carry the
   *   answers so far («1 child · What»), without the «Book» title over the
   *   step's own question.
   * - `serviceSearch` — a grown-up's service list gets a search field.
   * - `bookedHero` — the confirmation leads with the day as a large leaf,
   *   with calendar and directions as buttons (see `contact.mapsUrl` and
   *   `policy.freeChangeHours`).
   * - `desktopPanel` — from `lg` up, a sticky «your appointment» panel beside
   *   the step replaces the summary bar.
   * - `manageMoveFurther` — the manage page's move reaches the whole booking
   *   window (the policy's `max_advance_days`), a week at a time; offers
   *   «anyone» beside the booked stylist; and sends a multi-service visit to
   *   the phone. Needs `moveFurther` from `loadManagePage` on `<ManageBooking>`.
   */
  screens: {
    recap: boolean;
    soonest: boolean;
    dayFullness: boolean;
    summaryDetail: boolean;
    hideDisabledNext: boolean;
    disabledNext: boolean;
    firstAvailableFaces: boolean;
    stylistEdgeFade: boolean;
    guestParty: boolean;
    childMenuFirst: boolean;
    wideLayouts: boolean;
    seatStylists: boolean;
    adultStepper: boolean;
    compactHeader: boolean;
    serviceSearch: boolean;
    bookedHero: boolean;
    desktopPanel: boolean;
    manageMoveFurther: boolean;
  };
  consent: {
    termsUrl: string | null;
    /** `null` = no marketing box. */
    marketing: {
      text: string;
      version: string;
      /**
       * The sentence on pages in another language, by language (`en`). Each
       * wording has a version of its own, so the filed consent names the one
       * the customer read.
       */
      translations?: Record<string, { text: string; version: string }>;
    } | null;
  };
  /** Namespaces browser storage keys: `<ns>:booking:draft`, … */
  storageNamespace: string;
  /**
   * `prodId` stamps every calendar file. `uidDomain` is for UIDs the package
   * mints itself (`/react`, 0.1.0); a booking id passed in as `uid` is used as
   * is, so a calendar entry made before a site moved onto the package is still
   * the same entry after it.
   */
  ics: { prodId: string; uidDomain: string };
  monitoring: { enabled: boolean; sampleRate: number };
  /** Copy, merged over the built-in pack for `locale`. */
  labels?: Partial<BookingLabels>;
}

type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

/** What a site passes: `timeZone`, and whatever it wants to change. */
export type BookingConfigInput = { timeZone: string } & DeepPartial<
  Omit<BookingConfig, 'timeZone'>
>;

const DEFAULT_PATHS: BookingConfig['paths'] = {
  booking: '/bestill',
  manage: '/bestill/administrer',
  portal: '/min-side',
  portalLogin: '/min-side/logg-inn',
  api: '/api/booking',
  portalApi: '/api/portal',
  avatar: '/api/booking/avatar',
};

/** Everything but `timeZone` (required) and the portal cookie names (derived). */
function defaults(): Omit<BookingConfig, 'timeZone' | 'portal'> & {
  portal: Omit<
    BookingConfig['portal'],
    'nextCookieName' | 'vippsBindingCookieName' | 'vippsLinkCookieName' | 'returnPaths'
  >;
} {
  return {
    locale: 'nb-NO',
    currency: 'NOK',
    priceFormat: 'unit',
    phone: { country: 'NO', validate: 'strict' },
    paths: { ...DEFAULT_PATHS },
    query: {
      category: 'kategori',
      service: 'tjeneste',
      stylist: 'frisor',
      party: 'antall',
      who: 'hvem',
      time: 'tid',
      resume: 'resume',
      rebookService: 'service',
      rebookStylist: 'stylist',
    },
    whoValues: { child: 'barn', adult: 'voksen' },
    categories: [
      { key: 'barn', audience: 'child' },
      { key: 'annet', audience: 'any' },
    ],
    fallbackCategory: 'annet',
    party: {
      maxPeople: 3,
      allowParallel: true,
      askWhoFirst: true,
      maxServicesPerPerson: 1,
      adultTogether: false,
      guestStartEmpty: false,
      skipWhoStep: false,
    },
    window: { rangeDays: 7, prefetchLimit: 4, prefetchCategory: null },
    dayparts: [
      { key: 'formiddag', from: 0, to: 12 },
      { key: 'ettermiddag', from: 12, to: 17 },
      { key: 'kveld', from: 17, to: 24 },
    ],
    handoffUrl: null,
    contact: { phone: null, address: null, name: '', mapsUrl: null },
    policy: { freeChangeHours: null },
    portal: { enabled: false, methods: ['email_code'], cookieName: 'booking_portal' },
    account: { required: false },
    details: { emailRequired: false },
    screens: {
      recap: false,
      soonest: false,
      dayFullness: false,
      summaryDetail: false,
      hideDisabledNext: false,
      disabledNext: false,
      firstAvailableFaces: false,
      stylistEdgeFade: false,
      guestParty: false,
      childMenuFirst: false,
      wideLayouts: false,
      seatStylists: false,
      adultStepper: false,
      compactHeader: false,
      serviceSearch: false,
      bookedHero: false,
      desktopPanel: false,
      manageMoveFurther: false,
    },
    consent: { termsUrl: null, marketing: null },
    storageNamespace: 'medal',
    ics: { prodId: '-//Medal Social//Booking//EN', uidDomain: 'booking.invalid' },
    monitoring: { enabled: true, sampleRate: 1 },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Objects merge key by key; arrays, scalars and `null` replace. Only
 * `undefined` keeps the default — `paths.portal: null` means «no portal».
 */
function merge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (!isRecord(base) || !isRecord(patch)) return patch;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) out[key] = merge(base[key], value);
  return out;
}

function validTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function validLocale(value: string): boolean {
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

const path = z.string().regex(/^\/[^\s?#]*$/, 'must be a root-relative path');
const consentWording = z.object({ text: z.string().min(1), version: z.string().min(1) });
const key = z.string().regex(/^[\w-]{1,64}$/, 'must be 1–64 word characters');
/** Group keys and `?hvem=` values are matched against a lower-cased query value. */
const lowerKey = z.string().regex(/^[a-z0-9_-]{1,64}$/, 'must be 1–64 lower-case word characters');
/** A prefix must end at a segment boundary, or `/flow` would also admit `/flow-evil`. */
const prefix = path.refine((value) => value.endsWith('/'), 'a prefix must end with /');
/** The longest cookie name the config takes. */
const MAX_COOKIE_NAME = 128;
/** RFC 6265 token characters, which is every name a browser keeps intact. */
const cookieName = z.string().regex(/^[!#$%&'*+\-.^_`|~0-9A-Za-z]{1,128}$/);

/**
 * How each secondary portal cookie name derives from `portal.cookieName` when
 * the site sets none — the prefix and suffix, so a too-long base can be
 * reported against the name the site actually wrote.
 */
const DERIVED_COOKIE_NAMES = {
  nextCookieName: { prefix: '', suffix: '_next' },
  vippsBindingCookieName: { prefix: '__Host-', suffix: '_vipps_bind' },
  vippsLinkCookieName: { prefix: '', suffix: '_vipps_link' },
} as const;

type DerivedCookieName = keyof typeof DERIVED_COOKIE_NAMES;

/**
 * A derived name that would be too long, said about `portal.cookieName`
 * (which the site wrote) rather than a name it never set. `null` when every
 * derived name fits — the schema then judges the characters as usual — and
 * when the base is not a string at all (a runtime input the types did not
 * catch): the schema's own issue on `portal.cookieName` says so.
 */
function derivedCookieNameIssue(
  session: unknown,
  derived: readonly DerivedCookieName[]
): { path: string; message: string } | null {
  if (typeof session !== 'string') return null;
  const tooLong = derived.filter((name) => {
    const { prefix, suffix } = DERIVED_COOKIE_NAMES[name];
    return prefix.length + session.length + suffix.length > MAX_COOKIE_NAME;
  });
  if (tooLong.length === 0) return null;
  const room = Math.min(
    ...tooLong.map((name) => {
      const { prefix, suffix } = DERIVED_COOKIE_NAMES[name];
      return MAX_COOKIE_NAME - prefix.length - suffix.length;
    })
  );
  return {
    path: 'portal.cookieName',
    message: `must be at most ${room} characters, or the derived ${tooLong
      .map((name) => `portal.${name}`)
      .join(', ')} would exceed ${MAX_COOKIE_NAME}; shorten it or set ${
      tooLong.length === 1 ? 'that name' : 'those names'
    } explicitly`,
  };
}

const schema = z
  .object({
    timeZone: z.string().refine(validTimeZone, 'must be an IANA time zone'),
    locale: z.string().refine(validLocale, 'must be a BCP-47 locale'),
    currency: z.string().regex(/^[A-Z]{3}$/, 'must be an ISO 4217 code'),
    priceFormat: z.enum(['unit', 'dash']),
    phone: z.object({
      country: z.string().regex(/^[A-Z]{2}$/),
      validate: z.enum(['strict', 'loose']),
    }),
    paths: z.object({
      booking: path,
      manage: path,
      portal: path.nullable(),
      portalLogin: path,
      api: path,
      portalApi: path,
      avatar: path,
    }),
    query: z.object({
      category: key,
      service: key,
      stylist: key,
      party: key,
      who: key,
      time: key,
      resume: key,
      rebookService: key,
      rebookStylist: key,
    }),
    whoValues: z.object({ child: lowerKey, adult: lowerKey }),
    categories: z
      .array(
        z.object({
          key: lowerKey,
          audience: z.enum(['child', 'adult', 'any']),
          adultEquivalent: z
            .union([
              lowerKey,
              z.array(z.object({ nameIncludes: z.string().min(1), category: lowerKey })),
            ])
            .optional(),
        })
      )
      .min(1),
    fallbackCategory: lowerKey,
    party: z.object({
      maxPeople: z.number().int().min(1).max(20),
      allowParallel: z.boolean(),
      askWhoFirst: z.boolean(),
      maxServicesPerPerson: z.number().int().min(1).max(4),
      adultTogether: z.boolean(),
      guestStartEmpty: z.boolean(),
      skipWhoStep: z.boolean(),
    }),
    window: z.object({
      rangeDays: z.number().int().min(1).max(MAX_RANGE_DAYS),
      followPolicy: z.boolean().optional(),
      prefetchLimit: z.number().int().min(0).max(20),
      prefetchCategory: lowerKey.nullable(),
    }),
    dayparts: z
      .array(
        z.object({
          key,
          from: z.number().int().min(0).max(23),
          to: z.number().int().min(1).max(24),
        })
      )
      .min(1),
    handoffUrl: z.url({ protocol: /^https?$/ }).nullable(),
    contact: z.object({
      phone: z.string().nullable(),
      address: z.string().nullable(),
      name: z.string(),
      mapsUrl: z.url({ protocol: /^https?$/ }).nullable(),
    }),
    policy: z.object({
      freeChangeHours: z
        .number()
        .int()
        .min(0)
        .max(24 * 60)
        .nullable(),
    }),
    portal: z.object({
      enabled: z.boolean(),
      methods: z.array(z.enum(['email_code', 'vipps'])),
      cookieName,
      nextCookieName: cookieName,
      vippsBindingCookieName: cookieName.refine(
        (name) => name.startsWith('__Host-'),
        'must carry the __Host- prefix'
      ),
      vippsLinkCookieName: cookieName,
      returnPaths: z.object({ exact: z.array(path), prefixes: z.array(prefix) }),
    }),
    account: z.object({ required: z.boolean() }),
    details: z.object({ emailRequired: z.boolean() }),
    screens: z.object({
      recap: z.boolean(),
      soonest: z.boolean(),
      dayFullness: z.boolean(),
      summaryDetail: z.boolean(),
      hideDisabledNext: z.boolean(),
      disabledNext: z.boolean(),
      firstAvailableFaces: z.boolean(),
      stylistEdgeFade: z.boolean(),
      guestParty: z.boolean(),
      childMenuFirst: z.boolean(),
      wideLayouts: z.boolean(),
      seatStylists: z.boolean(),
      adultStepper: z.boolean(),
      compactHeader: z.boolean(),
      serviceSearch: z.boolean(),
      bookedHero: z.boolean(),
      desktopPanel: z.boolean(),
      manageMoveFurther: z.boolean(),
    }),
    consent: z.object({
      termsUrl: z.string().min(1).nullable(),
      marketing: consentWording
        .extend({
          translations: z.record(z.string().regex(/^[a-z]{2,3}$/), consentWording).optional(),
        })
        .refine(({ version, translations }) => {
          const versions = [version, ...Object.values(translations ?? {}).map((t) => t.version)];
          return new Set(versions).size === versions.length;
        }, 'each language needs a version of its own')
        .nullable(),
    }),
    storageNamespace: key,
    ics: z.object({ prodId: z.string().regex(/^-\/\/.+\/\/.+$/), uidDomain: z.string().min(1) }),
    monitoring: z.object({ enabled: z.boolean(), sampleRate: z.number().min(0).max(1) }),
    labels: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
  })
  .superRefine((config, ctx) => {
    const keys = config.categories.map((category) => category.key);
    const known = new Set(keys);
    if (known.size !== keys.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['categories'],
        message: 'category keys must be unique',
      });
    }
    if (!known.has(config.fallbackCategory)) {
      ctx.addIssue({
        code: 'custom',
        path: ['fallbackCategory'],
        message: 'must be one of the categories',
      });
    }
    if (config.window.prefetchCategory !== null && !known.has(config.window.prefetchCategory)) {
      ctx.addIssue({
        code: 'custom',
        path: ['window', 'prefetchCategory'],
        message: 'must be one of the categories',
      });
    }
    config.categories.forEach((category, index) => {
      const targets =
        category.adultEquivalent === undefined
          ? []
          : typeof category.adultEquivalent === 'string'
            ? [category.adultEquivalent]
            : category.adultEquivalent.map((rule) => rule.category);
      for (const target of targets) {
        if (!known.has(target)) {
          ctx.addIssue({
            code: 'custom',
            path: ['categories', index, 'adultEquivalent'],
            message: `«${target}» is not one of the categories`,
          });
        }
      }
    });
    // Contiguous and covering the whole day, so every hour has exactly one part.
    let hour = 0;
    config.dayparts.forEach((part, index) => {
      if (part.from !== hour || part.to <= part.from) {
        ctx.addIssue({
          code: 'custom',
          path: ['dayparts', index],
          message: 'dayparts must run contiguously from 0 to 24',
        });
      }
      hour = part.to;
    });
    if (hour !== 24) {
      ctx.addIssue({ code: 'custom', path: ['dayparts'], message: 'dayparts must end at 24' });
    }
    if (config.portal.methods.length === 0 && config.portal.enabled) {
      ctx.addIssue({
        code: 'custom',
        path: ['portal', 'methods'],
        message: 'an enabled portal needs a login method',
      });
    }
    if (config.party.skipWhoStep && config.party.maxPeople !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['party', 'skipWhoStep'],
        message: 'skipWhoStep needs party.maxPeople 1',
      });
    }
    if (config.account.required && !config.portal.enabled) {
      ctx.addIssue({
        code: 'custom',
        path: ['account', 'required'],
        message: 'account.required needs portal.enabled',
      });
    }
  });

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** Thrown with zod's issue list when a config does not validate. */
export class BookingConfigError extends Error {
  readonly issues: ReadonlyArray<{ path: string; message: string }>;

  constructor(issues: ReadonlyArray<{ path: string; message: string }>) {
    super(
      `Invalid booking config:\n${issues.map((issue) => `  ${issue.path}: ${issue.message}`).join('\n')}`
    );
    this.name = 'BookingConfigError';
    this.issues = issues;
  }
}

/**
 * The site's partial config with every default filled, validated and frozen.
 *
 * The portal's three secondary cookie names derive from `cookieName` unless
 * set, and a login may return to the booking page unless `returnPaths` says
 * otherwise. Idempotent: a resolved config resolves to an equal one.
 */
export function resolveBookingConfig(input: BookingConfigInput): Readonly<BookingConfig> {
  const merged = merge(defaults(), input) as Omit<BookingConfig, 'portal'> & {
    portal: Partial<BookingConfig['portal']> & Pick<BookingConfig['portal'], 'cookieName'>;
  };
  const session = merged.portal.cookieName;
  const candidate = {
    ...merged,
    portal: {
      ...merged.portal,
      nextCookieName: merged.portal.nextCookieName ?? `${session}_next`,
      vippsBindingCookieName:
        merged.portal.vippsBindingCookieName ?? `__Host-${session}_vipps_bind`,
      vippsLinkCookieName: merged.portal.vippsLinkCookieName ?? `${session}_vipps_link`,
      returnPaths: {
        exact: merged.portal.returnPaths?.exact ?? [merged.paths.booking],
        prefixes: merged.portal.returnPaths?.prefixes ?? [],
      },
    },
  };
  const derived = (Object.keys(DERIVED_COOKIE_NAMES) as DerivedCookieName[]).filter(
    (name) => merged.portal[name] === undefined
  );
  const result = schema.safeParse(candidate);
  if (!result.success) {
    const lengthIssue = derivedCookieNameIssue(session, derived);
    const issues = result.error.issues
      .map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
      // The derived names' own complaints are the base name's, said once.
      .filter(
        (issue) => lengthIssue === null || !derived.some((name) => issue.path === `portal.${name}`)
      );
    throw new BookingConfigError(lengthIssue === null ? issues : [lengthIssue, ...issues]);
  }
  return deepFreeze(result.data as BookingConfig);
}
