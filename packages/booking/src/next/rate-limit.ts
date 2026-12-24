/**
 * The per-visitor limit a site gets without passing its own `rateLimit`.
 *
 * Medal limits each API key, and a site is one key: without a limit per
 * visitor, one of them can spend the whole site's logins or bookings for the
 * minute. This covers the calls that reach Medal every time — login, create,
 * manage and calendar links; the catalogue is cached.
 *
 * It counts in this process's memory (one Workers isolate, one Node process),
 * so it is a floor and not an exact quota. A site that needs one passes a
 * `rateLimit` backed by its platform.
 */

import { headers } from 'next/headers';
import type { BookingClientIp, BookingLogger, BookingRateLimit } from './options';
import { originFromHeaders } from './request';
import type { BookingRuntime } from './runtime';

const WINDOW_MS = 60_000;

/** Calls a minute for one visitor, by scope. A scope not named here is not limited. */
export const DEFAULT_RATE_LIMITS: Readonly<Record<string, number>> = Object.freeze({
  'portal/login/start': 10,
  'portal/login/verify': 10,
  'portal/vipps/start': 10,
  'portal/vipps/return': 10,
  'portal/vipps/link/verify': 10,
  'portal/email/start': 10,
  'portal/email/verify': 10,
  'booking/create': 20,
  'booking/manage': 30,
  'booking/calendar': 30,
});

/** Most visitors remembered at once, so a flood of addresses cannot grow the memory. */
const MAX_BUCKETS = 10_000;

/**
 * The bucket an address counts in: an IPv4 as it is, an IPv6 by its /64 (one
 * customer holds at least that many addresses). `null` for anything else.
 */
export function clientBucket(ip: string): string | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip;
  if (!ip.includes(':')) return null;
  let canonical: string;
  try {
    canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head, tail] = canonical.split('::').map((part) => (part === '' ? [] : part.split(':')));
  const groups =
    tail === undefined
      ? head
      : [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail];
  // An IPv4 written as IPv6 (`::ffff:203.0.113.7`): its /64 is everybody's.
  const mapped = groups.slice(0, 5).every((group) => group === '0') && groups[5] === 'ffff';
  return (mapped ? groups : groups.slice(0, 4)).join(':');
}

/** The default limiter over `clientIp`. A visitor without a readable address is not limited. */
export function createDefaultRateLimit(clientIp: BookingClientIp): BookingRateLimit {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (scope, request) => {
    const limit = DEFAULT_RATE_LIMITS[scope];
    if (limit === undefined) return false;
    const ip = clientIp(request)?.trim();
    const client = ip ? clientBucket(ip) : null;
    if (client === null) return false;

    const now = Date.now();
    const key = `${scope} ${client}`;
    const bucket = buckets.get(key);
    if (bucket !== undefined && now < bucket.resetAt) {
      bucket.count += 1;
      return bucket.count > limit;
    }
    // Re-inserted, so the map stays in the order the windows end.
    buckets.delete(key);
    for (const [oldest, { resetAt }] of buckets) {
      if (now < resetAt && buckets.size < MAX_BUCKETS) break;
      buckets.delete(oldest);
    }
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  };
}

/** On Cloudflare Workers the platform sets `cf-connecting-ip` itself; elsewhere a visitor can. */
function platformClientIp(): BookingClientIp | undefined {
  return globalThis.navigator?.userAgent === 'Cloudflare-Workers'
    ? (request) => request.headers.get('cf-connecting-ip')
    : undefined;
}

/** The limiter a runtime uses: the site's own, the default, or none. */
export function resolveRateLimit(
  options: { rateLimit?: BookingRateLimit | false; clientIp?: BookingClientIp },
  logger: Pick<BookingLogger, 'warn'>
): BookingRateLimit | null {
  if (options.rateLimit === false) return null;
  if (options.rateLimit) return options.rateLimit;
  const clientIp = options.clientIp ?? platformClientIp();
  if (clientIp) return createDefaultRateLimit(clientIp);
  logger.warn(
    {},
    '[@medalsocial/booking] No per-visitor rate limit: pass `clientIp` (or your own `rateLimit`) to createBookingServer, so one visitor cannot spend the whole site\u2019s Medal limits.'
  );
  return null;
}

/** The limiter, for a server action or a page, which has headers and no `Request`. */
export async function isRateLimited(
  rt: Pick<BookingRuntime, 'rateLimit' | 'baseUrl'>,
  scope: string
): Promise<boolean> {
  if (rt.rateLimit === null) return false;
  const incoming = await headers();
  const origin = originFromHeaders(incoming, rt.baseUrl() ?? 'http://localhost');
  return rt.rateLimit(scope, new Request(origin, { headers: new Headers(incoming) }));
}
