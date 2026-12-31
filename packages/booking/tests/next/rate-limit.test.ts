import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('next/headers', () => request);

import {
  clientBucket,
  createDefaultRateLimit,
  DEFAULT_RATE_LIMITS,
  isRateLimited,
  resolveRateLimit,
} from '../../src/next/rate-limit';

/** The limit a site gets without writing one: per visitor, scope and minute. */

const from = (ip: string | null) =>
  new Request('https://salong.example/', { headers: ip === null ? {} : { 'x-test-ip': ip } });
const clientIp = (incoming: Request) => incoming.headers.get('x-test-ip');

/** How many of `times` calls get through. */
async function allowed(
  limit: ReturnType<typeof createDefaultRateLimit>,
  scope: string,
  ip: string | null,
  times: number
) {
  let through = 0;
  for (let call = 0; call < times; call += 1) if (!(await limit(scope, from(ip)))) through += 1;
  return through;
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createDefaultRateLimit', () => {
  it('lets a visitor make the scope’s calls a minute, and starts over the next one', async () => {
    const limit = createDefaultRateLimit(clientIp);
    const most = DEFAULT_RATE_LIMITS['portal/login/verify'];
    expect(await allowed(limit, 'portal/login/verify', '203.0.113.1', most + 5)).toBe(most);
    vi.advanceTimersByTime(60_000);
    expect(await limit('portal/login/verify', from('203.0.113.1'))).toBe(false);
  });

  it('counts each visitor and each scope on its own', async () => {
    const limit = createDefaultRateLimit(clientIp);
    await allowed(limit, 'booking/create', '203.0.113.1', 50);
    expect(await limit('booking/create', from('203.0.113.1'))).toBe(true);
    expect(await limit('booking/create', from('203.0.113.2'))).toBe(false);
    expect(await limit('booking/manage', from('203.0.113.1'))).toBe(false);
  });

  it('never limits the cached catalogue, nor visitors it cannot tell apart', async () => {
    const limit = createDefaultRateLimit(clientIp);
    expect(await allowed(limit, 'booking/services', '203.0.113.1', 500)).toBe(500);
    expect(await allowed(limit, 'booking/create', null, 500)).toBe(500);
    expect(await allowed(limit, 'booking/create', 'unknown', 500)).toBe(500);
  });

  it('forgets the oldest visitors rather than growing without end', async () => {
    const limit = createDefaultRateLimit(clientIp);
    await allowed(limit, 'booking/create', '203.0.113.1', 50);
    for (let index = 0; index < 10_000; index += 1) {
      limit('booking/create', from(`10.${index >> 16}.${(index >> 8) & 255}.${index & 255}`));
    }
    expect(await limit('booking/create', from('203.0.113.1'))).toBe(false);
  });
});

describe('clientBucket', () => {
  it('is the IPv4 itself, and the /64 of an IPv6', () => {
    expect(clientBucket('203.0.113.7')).toBe('203.0.113.7');
    expect(clientBucket('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2');
    expect(clientBucket('2001:DB8:1:2::9')).toBe('2001:db8:1:2');
    expect(clientBucket('::1')).toBe('0:0:0:0');
  });

  it('keeps IPv4 addresses written as IPv6 apart', () => {
    expect(clientBucket('::ffff:203.0.113.7')).not.toBe(clientBucket('::ffff:203.0.113.8'));
  });

  it('is null for anything else', () => {
    expect(clientBucket('somebody')).toBeNull();
    expect(clientBucket('not:an:address')).toBeNull();
  });
});

describe('resolveRateLimit', () => {
  const logger = { warn: vi.fn() };
  beforeEach(() => logger.warn.mockClear());

  it('is the site’s own limiter, or none when it says so', () => {
    const own = () => true;
    expect(resolveRateLimit({ rateLimit: own, clientIp }, logger)).toBe(own);
    expect(resolveRateLimit({ rateLimit: false, clientIp }, logger)).toBeNull();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('is the default over the site’s clientIp', async () => {
    const limit = resolveRateLimit({ clientIp }, logger);
    if (limit === null) throw new Error('no limiter');
    expect(await allowed(limit as never, 'booking/create', '203.0.113.1', 99)).toBe(20);
  });

  it('reads cf-connecting-ip by itself on Workers, where no visitor can write it', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
    const limit = resolveRateLimit({}, logger);
    const incoming = new Request('https://salong.example/', {
      headers: { 'cf-connecting-ip': '203.0.113.1' },
    });
    for (let call = 0; call < 20; call += 1)
      expect(await limit?.('booking/create', incoming)).toBe(false);
    expect(await limit?.('booking/create', incoming)).toBe(true);
  });

  it('trusts no header anywhere else: no limiter, and a warning that says what to pass', () => {
    vi.stubGlobal('navigator', undefined);
    expect(resolveRateLimit({}, logger)).toBeNull();
    expect(logger.warn).toHaveBeenCalledWith({}, expect.stringContaining('`clientIp`'));
  });
});

describe('isRateLimited', () => {
  it('asks the limiter with the visitor’s headers, on the site’s origin', async () => {
    request.headers.mockResolvedValue(new Headers({ 'x-test-ip': '203.0.113.1' }));
    const rateLimit = vi.fn((_scope: string, _request: Request) => true);
    expect(await isRateLimited({ rateLimit, baseUrl: () => undefined }, 'booking/manage')).toBe(
      true
    );
    const [scope, asked] = rateLimit.mock.calls[0];
    expect(scope).toBe('booking/manage');
    expect(asked.url).toBe('http://localhost/');
    expect(clientIp(asked)).toBe('203.0.113.1');
  });

  it('reads nothing when there is no limiter', async () => {
    request.headers.mockClear();
    expect(
      await isRateLimited({ rateLimit: null, baseUrl: () => undefined }, 'booking/manage')
    ).toBe(false);
    expect(request.headers).not.toHaveBeenCalled();
  });
});
