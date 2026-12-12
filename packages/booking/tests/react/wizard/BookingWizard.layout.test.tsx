import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pinAForeignViewerClock } from '../../support/viewer-clock';

/**
 * Layout stability and orientation in the wizard shell: skeletons while things
 * load, scroll and focus on a step change, and the restore gate that stops a
 * refreshed confirmation or a Vipps return from flashing step 1 first.
 */

const location = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(location.search),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

/** Step 1, counted: the restore gate's promise is that it never renders. */
const serviceStepRenders = vi.hoisted(() => ({ count: 0 }));
/** The props the time step's skeleton was last drawn with. */
const timeSkeleton = vi.hoisted(() => ({
  props: null as Record<string, unknown> | null,
  all: [] as Record<string, unknown>[],
}));
/** Read through a function, so a reset to `null` above does not narrow it for good. */
const lastTimeSkeleton = () => timeSkeleton.props;
vi.mock('@medalsocial/meda/booking', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@medalsocial/meda/booking')>();
  return {
    ...actual,
    ServiceScreen: (props: Parameters<typeof actual.ServiceScreen>[0]) => {
      serviceStepRenders.count += 1;
      return actual.ServiceScreen(props);
    },
    TimeScreenSkeleton: (props: Parameters<typeof actual.TimeScreenSkeleton>[0]) => {
      timeSkeleton.props = props as unknown as Record<string, unknown>;
      timeSkeleton.all.push(timeSkeleton.props);
      return actual.TimeScreenSkeleton(props);
    },
  };
});

import { createAttemptStore } from '../../../src/core/attempt-store';
import { resolveBookingConfig } from '../../../src/core/config';
import { createDraftStore } from '../../../src/core/draft-store';
import type { BookingServiceDto, BookingSlotDto } from '../../../src/core/types';
import { BookingWizard as PackageWizard } from '../../../src/react/BookingWizard';
import { TEST_LABELS } from '../../support/labels';
import { BookingWizard } from '../../support/legacy-wizard';
import { PARITY_CONFIG } from '../../support/parity-config';

const { ATTEMPT_STORAGE_KEY, rememberConfirmed, rememberPending } = createAttemptStore(
  PARITY_CONFIG.storageNamespace
);
const { stashDraft } = createDraftStore(PARITY_CONFIG.storageNamespace);

pinAForeignViewerClock();

const pad = (value: number) => String(value).padStart(2, '0');
function osloTs(day: number, hour: number, minute = 0): number {
  return Date.parse(`2026-09-${pad(day)}T${pad(hour)}:${pad(minute)}:00+02:00`);
}
const NOW = osloTs(2, 8);

const GUTTEKLIPP: BookingServiceDto = {
  id: 'svc-gutt',
  name: 'Gutteklipp',
  category: 'barn',
  durationMinutes: 30,
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  priceOre: 49_000,
  maxPerBooking: 3,
  weekendSurchargePct: 10,
  bookableOnline: true,
};

const SARA = {
  id: 'res-sara',
  name: 'Sara (Salong Demo)',
  photoUrl: null,
  bio: null,
  serviceIds: [GUTTEKLIPP.id],
  sortOrder: 1,
};

const OPEN_WEEK = [2, 3, 4, 5, 6, 7, 8].map((day) => ({
  dayKey: `2026-09-${pad(day)}`,
  opensTs: osloTs(day, 10),
  closesTs: osloTs(day, 17),
  lastStartTs: osloTs(day, 16, 30),
}));

const SLOTS: BookingSlotDto[] = [{ startTs: osloTs(2, 13), resourceId: SARA.id }];

interface Holds {
  resources?: Promise<void>;
  availability?: Promise<void>;
  create?: Promise<void>;
  /** The stylist list the resources route answers with; `[SARA]` by default. */
  resourceList?: unknown[];
}

function stubApi(holds: Holds = {}) {
  const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const { pathname } = new URL(String(input), 'https://example.test');
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      if (pathname.startsWith('/api/booking/resources')) {
        if (holds.resources) await holds.resources;
        return json({ resources: holds.resourceList ?? [SARA], nextAvailableTs: {} });
      }
      if (pathname.startsWith('/api/booking/availability')) {
        if (holds.availability) await holds.availability;
        return json({ slots: SLOTS });
      }
      if (pathname.startsWith('/api/booking/schedule')) return json({ days: OPEN_WEEK });
      if (pathname.startsWith('/api/booking/create')) {
        if (holds.create) await holds.create;
        return { ok: true, status: 201, json: async () => ({ bookings: [{ id: 'bk_1' }] }) };
      }
      throw new Error(`unexpected fetch: ${pathname}`);
    })
  );
  return { bodies };
}

function held() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function wizard(props: Partial<Parameters<typeof BookingWizard>[0]> = {}) {
  return (
    <BookingWizard
      services={[GUTTEKLIPP]}
      phone="22 33 44 55"
      rangeStart={NOW}
      rangeDays={7}
      {...props}
    />
  );
}

const SUBMITTED = {
  items: [{ service: GUTTEKLIPP, bookedForName: 'Jonas' }],
  startTs: osloTs(2, 13),
  partyMode: 'sequential' as const,
  resourceIds: [SARA.id],
  stylistNames: ['Sara (Salong Demo)'],
};

let scrollIntoView: ReturnType<typeof vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>>;
let reducedMotion = false;

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  window.sessionStorage.clear();
  location.search = '';
  serviceStepRenders.count = 0;
  reducedMotion = false;
  scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(scrollIntoView);
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') && reducedMotion,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('BookingWizard — step changes', () => {
  it('leaves focus and scroll alone on first mount', () => {
    stubApi();
    render(wizard());

    expect(screen.getByRole('heading', { name: 'Hvem skal klippes?' })).not.toHaveFocus();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('scrolls the wizard into view and focuses the new step’s heading', async () => {
    stubApi();
    const user = userEvent.setup();
    render(wizard());

    await user.click(screen.getByRole('radio', { name: '1 barn' }));
    await user.click(await screen.findByRole('button', { name: /Gutteklipp/ }));

    const heading = await screen.findByRole('heading', { name: 'Hvem vil du gå til?' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('jumps rather than glides for a visitor who asked for reduced motion', async () => {
    reducedMotion = true;
    stubApi();
    const user = userEvent.setup();
    render(wizard());

    await user.click(screen.getByRole('radio', { name: '1 barn' }));
    await user.click(await screen.findByRole('button', { name: /Gutteklipp/ }));

    await waitFor(() =>
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' })
    );
  });
});

describe('BookingWizard — loading without moving', () => {
  it('holds stylist placeholders while the list is on its way, and names them cleanly after', async () => {
    const resources = held();
    stubApi({ resources: resources.promise });
    const user = userEvent.setup();
    const { container } = render(wizard());

    await user.click(screen.getByRole('radio', { name: '1 barn' }));
    await user.click(await screen.findByRole('button', { name: /Gutteklipp/ }));
    await screen.findByRole('heading', { name: 'Hvem vil du gå til?' });
    expect(container.querySelectorAll('[data-testid="stylist-skeleton"]')).toHaveLength(5);

    await act(async () => resources.release());
    expect(await screen.findByRole('radio', { name: /^Sara/ })).toBeInTheDocument();
    expect(container.querySelector('[data-testid="stylist-skeleton"]')).toBeNull();
    expect(screen.queryByText(/Salong Demo/)).toBeNull();
  });

  /**
   * A saved draft names Sara, and the stylist list is still on its way. The
   * group must not say «nobody chosen», nor put the tab stop on «Første
   * ledige» — the one answer the parent did NOT give.
   */
  function stashSaraDraft() {
    stashDraft({
      items: [{ serviceId: GUTTEKLIPP.id, bookedForName: null, bookedForBirthYear: null }],
      resourceId: SARA.id,
      partyMode: 'sequential',
      startTs: null,
      resolvedResourceId: null,
      partyResourceIds: null,
    });
    location.search = '?resume=1';
  }

  it('holds a checked stand-in for a restored stylist until the list lands', async () => {
    const resources = held();
    stubApi({ resources: resources.promise });
    stashSaraDraft();
    const { container } = render(wizard());

    const group = await screen.findByRole('radiogroup', { name: 'Hvem vil du gå til?' });
    expect(group).toHaveAttribute('aria-busy', 'true');
    const standIn = screen.getByRole('radio', { name: 'Valgt frisør' });
    expect(standIn).toHaveAttribute('aria-checked', 'true');
    expect(standIn).toHaveAttribute('tabindex', '0');
    expect(standIn).toHaveClass('h-32', 'md:h-24');
    const first = screen.getByRole('radio', { name: 'Første ledige' });
    expect(first).toHaveAttribute('aria-checked', 'false');
    expect(first).toHaveAttribute('tabindex', '-1');
    // The stand-in takes one placeholder's place: the row is as long as ever.
    expect(container.querySelectorAll('[data-testid="stylist-skeleton"]')).toHaveLength(4);

    await act(async () => resources.release());
    const sara = await screen.findByRole('radio', { name: /^Sara/ });
    expect(sara).toHaveAttribute('aria-checked', 'true');
    expect(sara).toHaveAttribute('tabindex', '0');
    expect(screen.queryByRole('radio', { name: 'Valgt frisør' })).toBeNull();
    expect(group).toHaveAttribute('aria-busy', 'false');
  });

  it('falls back to «Første ledige», and says so, when the restored stylist is gone', async () => {
    const resources = held();
    const MARCUS = { ...SARA, id: 'res-marcus', name: 'Marcus', sortOrder: 2 };
    stubApi({ resources: resources.promise, resourceList: [MARCUS] });
    stashSaraDraft();
    render(wizard());

    expect(await screen.findByRole('radio', { name: 'Valgt frisør' })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    await act(async () => resources.release());
    await screen.findByRole('radio', { name: /^Marcus/ });
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Første ledige' })).toHaveAttribute(
        'aria-checked',
        'true'
      )
    );
    expect(screen.queryByRole('radio', { name: 'Valgt frisør' })).toBeNull();
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('status')
          .some((node) => node.textContent?.includes('Frisøren du valgte er ikke ledig'))
      ).toBe(true)
    );
  });

  it('draws the time step as a skeleton, not a one-line «Henter …», until the openings land', async () => {
    const availability = held();
    stubApi({ availability: availability.promise });
    const user = userEvent.setup();
    const { container } = render(wizard({ initialResources: [SARA] }));

    await user.click(screen.getByRole('radio', { name: '1 barn' }));
    await user.click(await screen.findByRole('button', { name: /Gutteklipp/ }));
    await screen.findByRole('heading', { name: 'Når passer det?' });
    expect(container.querySelectorAll('[data-testid="day-chip-skeleton"]')).toHaveLength(7);
    expect(container.querySelector('[data-testid="slot-skeleton"]')).not.toBeNull();

    await act(async () => availability.release());
    expect(await screen.findByRole('button', { name: '13:00' })).toBeInTheDocument();
    expect(container.querySelector('[data-testid="slot-skeleton"]')).toBeNull();
  });

  it('hands the time skeleton the step’s own soonest, dayFullness and layout', async () => {
    const shapes = [
      [{}, { soonest: undefined, dayFullness: false, layout: 'stack' }],
      [
        { soonest: true, dayFullness: true, wideLayouts: true },
        { dayFullness: true, layout: 'adaptive' },
      ],
    ] as const;
    for (const [screens, expected] of shapes) {
      const availability = held();
      stubApi({ availability: availability.promise });
      timeSkeleton.props = null;
      const config = resolveBookingConfig({
        ...PARITY_CONFIG,
        screens: { ...PARITY_CONFIG.screens, ...screens },
      });
      const user = userEvent.setup();
      const { unmount } = render(
        <PackageWizard
          config={config}
          labels={TEST_LABELS}
          seed={{ services: [GUTTEKLIPP], resources: [SARA], fromTs: NOW }}
          rangeDays={7}
        />
      );
      await user.click(screen.getByRole('radio', { name: '1 barn' }));
      await user.click(await screen.findByRole('button', { name: /Gutteklipp/ }));
      await screen.findByRole('heading', { name: 'Når passer det?' });
      const drawn = lastTimeSkeleton();
      expect(drawn).toMatchObject({ ...expected, monthView: true, days: 7 });
      expect(drawn?.dayparts).toBeGreaterThan(0);
      if ('soonest' in screens) {
        // The step's row, with its stylist line: what the real step draws for one person.
        expect(drawn?.soonest).toEqual({ resolveStylist: expect.any(Function) });
        const held = drawn?.soonest as { resolveStylist: () => unknown };
        expect(held.resolveStylist()).toBeNull();
      }
      await act(async () => availability.release());
      unmount();
    }
  });
});

describe('BookingWizard — the restore gate', () => {
  it('opens a refreshed confirmation without ever drawing step 1', async () => {
    stubApi();
    rememberConfirmed(
      { nonce: 'n1' },
      { bookings: [{ id: 'bk_1', manageHref: null }], submitted: SUBMITTED }
    );

    render(wizard());

    expect(
      await screen.findByRole('heading', { name: 'Timen er bekreftet! 🎉' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Sara/)).toBeInTheDocument();
    expect(screen.queryByText(/Salong Demo/)).toBeNull();
    expect(serviceStepRenders.count).toBe(0);
  });

  /**
   * A deep link is a parent here to book. An old confirmation this tab still
   * remembers must not swallow it — neither in the gate script (which would
   * hide step 1 behind the skeleton) nor in the mount effect (which would
   * show «Timen er bekreftet» and throw the link away).
   */
  it.each([['?kategori=barn'], [`?tjeneste=${'svc-gutt'}`], ['?frisor=sara'], ['?antall=2']])(
    'lets a fresh deep link (%s) beat a remembered confirmation',
    async (search) => {
      stubApi();
      rememberConfirmed(
        { nonce: 'n1' },
        { bookings: [{ id: 'bk_1', manageHref: null }], submitted: SUBMITTED }
      );
      location.search = search;

      render(wizard());

      expect(screen.queryByTestId('restore-skeleton')).toBeNull();
      await waitFor(() =>
        expect(screen.queryByRole('heading', { name: 'Timen er bekreftet! 🎉' })).toBeNull()
      );
      expect(screen.queryByRole('heading', { name: 'Timen er bekreftet! 🎉' })).toBeNull();
      // Forgotten, not merely hidden: a reload must not bring it back either.
      expect(window.sessionStorage.getItem(ATTEMPT_STORAGE_KEY) ?? '').not.toContain('confirmed');
    }
  );

  it('holds the skeleton while a pending attempt is replayed, then shows its answer', async () => {
    const create = held();
    const { bodies } = stubApi({ create: create.promise });
    rememberPending({ nonce: 'n1' }, { submission: { items: [] } as never, submitted: SUBMITTED });

    render(wizard());

    // It may land on the confirmation or back on the wizard: a neutral block,
    // no wizard header and no confirmation that may never come.
    expect(screen.getByTestId('restore-skeleton')).toHaveAttribute(
      'data-restore-target',
      'pending'
    );
    expect(screen.getByTestId('restore-skeleton').querySelector('.size-9')).toBeNull();
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(screen.getByTestId('restore-skeleton')).toBeInTheDocument();

    await act(async () => create.release());
    expect(
      await screen.findByRole('heading', { name: 'Timen er bekreftet! 🎉' })
    ).toBeInTheDocument();
    expect(serviceStepRenders.count).toBe(0);
  });

  it('replays on a browser without AbortSignal.timeout (Safari before 16)', async () => {
    // The call threw there, so the replay never left and a booking the
    // visitor had made was shown as «we do not know yet».
    const original = AbortSignal.timeout;
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true });
    try {
      const { bodies } = stubApi();
      rememberPending(
        { nonce: 'n1' },
        { submission: { items: [] } as never, submitted: SUBMITTED }
      );

      render(wizard());

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(
        await screen.findByRole('heading', { name: 'Timen er bekreftet! 🎉' })
      ).toBeInTheDocument();
    } finally {
      Object.defineProperty(AbortSignal, 'timeout', { value: original, configurable: true });
    }
  });

  it('gives a replay that never answers 15 s, then settles on the ambiguous state', async () => {
    // The gate is bounded: a create request that hangs would otherwise hold
    // the skeleton up for ever. The timeout's signal is taken over so the test
    // can fire it; the fetch honours it the way the browser's does.
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown, init?: RequestInit) => {
        const { pathname } = new URL(String(input), 'https://example.test');
        if (pathname.startsWith('/api/booking/create')) {
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('The operation timed out.', 'TimeoutError'))
            );
          });
        }
        return { ok: true, status: 200, json: async () => ({}) };
      })
    );
    rememberPending({ nonce: 'n1' }, { submission: { items: [] } as never, submitted: SUBMITTED });

    render(wizard());

    expect(screen.getByTestId('restore-skeleton')).toBeInTheDocument();
    await waitFor(() => expect(timeout).toHaveBeenCalledWith(15_000));
    expect(screen.getByTestId('restore-skeleton')).toBeInTheDocument();

    await act(async () => controller.abort());

    await waitFor(() => expect(screen.queryByTestId('restore-skeleton')).toBeNull());
    // The same «we do not know yet» state an ambiguous replay always lands in,
    // with the attempt kept for the next try.
    expect(screen.getByRole('alert')).toBeInTheDocument();
    // Over the page rather than above the step: it pushes nothing down.
    expect(screen.getByRole('alert').parentElement).toHaveAttribute('data-testid', 'wizard-alert');
    // Clear of the summary bar (`h-16`, with or without its detail line).
    expect(screen.getByTestId('wizard-alert')).toHaveClass('fixed', 'bottom-24');
    expect(window.sessionStorage.getItem('demo:booking:attempt')).toContain('pending');

    // Closable, so it never sits over rows the visitor needs; the attempt stays.
    await act(async () => screen.getByRole('button', { name: 'Lukk' }).click());
    expect(screen.queryByTestId('wizard-alert')).toBeNull();
    expect(window.sessionStorage.getItem('demo:booking:attempt')).toContain('pending');
  });

  it('lets a site move the wizard alert with classNames.wizard.alertOverlay', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const { pathname } = new URL(String(input), 'https://example.test');
        if (pathname.startsWith('/api/booking/create')) {
          return { ok: false, status: 502, json: async () => ({ error: 'upstreamError' }) };
        }
        return { ok: true, status: 200, json: async () => ({}) };
      })
    );
    rememberPending({ nonce: 'n1' }, { submission: { items: [] } as never, submitted: SUBMITTED });

    render(
      <PackageWizard
        config={resolveBookingConfig(PARITY_CONFIG)}
        labels={TEST_LABELS}
        seed={{ services: [GUTTEKLIPP], resources: [SARA], fromTs: NOW }}
        rangeDays={7}
        classNames={{ wizard: { alertOverlay: 'site-overlay' } }}
      />
    );

    expect(await screen.findByTestId('wizard-alert')).toHaveClass('site-overlay');
    expect(screen.getByTestId('wizard-alert')).not.toHaveClass('fixed');
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('brings a Vipps return back on its own step without step 1 in between', async () => {
    stubApi();
    stashDraft({
      items: [{ serviceId: GUTTEKLIPP.id, bookedForName: null, bookedForBirthYear: null }],
      resourceId: SARA.id,
      partyMode: 'sequential',
      startTs: osloTs(2, 13),
      resolvedResourceId: SARA.id,
      partyResourceIds: null,
    });
    location.search = '?resume=1';

    render(wizard({ initialResources: [SARA] }));

    expect(await screen.findByRole('heading', { name: 'Nesten ferdig!' })).toBeInTheDocument();
    expect(serviceStepRenders.count).toBe(0);
  });

  it('shows step 1 straight away when there is nothing to restore', () => {
    stubApi();
    render(wizard());
    expect(screen.queryByTestId('restore-skeleton')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Hvem skal klippes?' })).toBeInTheDocument();
  });

  /**
   * The server cannot see this tab's storage, so it renders step 1 — and the
   * inline script in that HTML hides it before first paint when there is
   * something to restore. Hydration then has to agree with the server's tree.
   */
  it('hydrates the server’s step 1 without a mismatch, hidden by the inline gate', async () => {
    stubApi();
    const html = renderToString(wizard());
    expect(html).toContain('Hvem skal klippes?');

    rememberConfirmed(
      { nonce: 'n1' },
      { bookings: [{ id: 'bk_1', manageHref: null }], submitted: SUBMITTED }
    );
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.append(host);
    // innerHTML does not run scripts; the browser would, during parsing.
    const script = host.querySelector('script');
    expect(script).not.toBeNull();
    expect(new Function(`return ${script?.textContent ?? ''}`)()).toBe(true);
    const root = host.querySelector('#booking-wizard');
    expect(root).toHaveAttribute('data-restoring', 'confirmation');
    // One hidden skeleton per screen a restore can land on; CSS shows the one named.
    const skeletons = [...host.querySelectorAll('[data-testid="restore-skeleton"]')];
    expect(skeletons.map((node) => node.getAttribute('data-restore-target'))).toEqual([
      'confirmation',
      'pending',
      'details',
      'when',
    ]);
    expect(skeletons[0]?.parentElement).toHaveClass(
      'hidden',
      'group-data-[restoring=confirmation]:block'
    );

    const errors = vi.spyOn(console, 'error');
    const recoverable = vi.fn();
    await act(async () => {
      hydrateRoot(host, wizard(), { onRecoverableError: recoverable });
    });

    expect(
      await screen.findByRole('heading', { name: 'Timen er bekreftet! 🎉' })
    ).toBeInTheDocument();
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(host.querySelector('#booking-wizard')).not.toHaveAttribute('data-restoring');
    expect(host.querySelector('script')).toBeNull();
    host.remove();
  });

  /** The server's copy of the details skeleton, for a site of the given shape. */
  function serverDetailsSkeleton(props: Partial<Parameters<typeof PackageWizard>[0]> = {}) {
    stubApi();
    const host = document.createElement('div');
    host.innerHTML = renderToString(
      <PackageWizard
        config={resolveBookingConfig(PARITY_CONFIG)}
        labels={TEST_LABELS}
        seed={{ services: [GUTTEKLIPP], resources: [SARA], fromTs: NOW }}
        rangeDays={7}
        {...props}
      />
    );
    const details = host.querySelector('[data-restore-target="details"]') as HTMLElement;
    const has = (id: string) => details.querySelector(`[data-testid="${id}"]`) !== null;
    return {
      gate: has('restore-skeleton-gate'),
      form: has('restore-skeleton-form'),
      recap: has('restore-skeleton-recap'),
      login: has('restore-skeleton-login'),
    };
  }

  it('draws the details skeleton the step will have: gate or form, recap, login row', () => {
    const actions = {
      startLogin: vi.fn(async () => ({ status: 'sent' as const })),
      startVipps: vi.fn(async () => null),
    };
    const config = (overrides: Record<string, unknown>) =>
      resolveBookingConfig({
        ...PARITY_CONFIG,
        screens: { ...PARITY_CONFIG.screens, recap: true },
        ...overrides,
      });
    const parent = {
      id: 'g1',
      firstName: 'Test',
      lastName: 'Forelder',
      email: 'forelder@example.com',
      phone: '+47 400 00 000',
      family: [],
    };

    // No login offered: the recap and the form.
    expect(serverDetailsSkeleton({ config: config({}) })).toEqual({
      gate: false,
      form: true,
      recap: true,
      login: false,
    });
    // The login offered along the way: its line over the form.
    expect(serverDetailsSkeleton({ config: config({}), actions })).toEqual({
      gate: false,
      form: true,
      recap: true,
      login: true,
    });
    // `account.required` and nobody logged in: the gate in place of the form,
    // and neither recap nor login row (the gate IS the login).
    expect(
      serverDetailsSkeleton({ config: config({ account: { required: true } }), actions })
    ).toEqual({ gate: true, form: false, recap: false, login: false });
    // … logged in already: the recap and the form.
    expect(
      serverDetailsSkeleton({
        config: config({ account: { required: true } }),
        actions,
        guardian: parent,
      })
    ).toEqual({ gate: false, form: true, recap: true, login: false });
  });

  it('ships the time skeleton for every visit shape, and the gate names the one to show', () => {
    stubApi();
    const host = document.createElement('div');
    host.innerHTML = renderToString(wizard());
    document.body.append(host);
    const when = host.querySelector('[data-restore-target="when"]') as HTMLElement;
    const variant = (shape: string) =>
      when.querySelector(`[class~="group-data-[restore-visit=${shape}]:block"]`);
    for (const shape of ['one', 'party', 'one-surcharge', 'party-surcharge']) {
      expect(variant(shape)).toHaveClass('hidden');
    }
    // The surcharge row only in the shapes that pay one.
    expect(variant('one')?.querySelector('[data-testid="surcharge-row-skeleton"]')).toBeNull();
    expect(
      variant('party-surcharge')?.querySelector('[data-testid="surcharge-row-skeleton"]')
    ).not.toBeNull();

    // Two children of a weekend-surcharged service, back from Vipps without a time.
    stashDraft({
      items: [
        { serviceId: GUTTEKLIPP.id, bookedForName: null, bookedForBirthYear: null },
        { serviceId: GUTTEKLIPP.id, bookedForName: null, bookedForBirthYear: null },
      ],
      resourceId: null,
      partyMode: 'sequential',
      startTs: null,
      resolvedResourceId: null,
      partyResourceIds: null,
    });
    location.search = '?resume=1';
    // The server rendered without `?resume=1`; re-render with it for the script.
    host.innerHTML = renderToString(wizard());
    const script = host.querySelector('script')?.textContent ?? '';
    expect(new Function(`return ${script}`)()).toBe(true);
    const root = host.querySelector('#booking-wizard');
    expect(root).toHaveAttribute('data-restoring', 'when');
    expect(root).toHaveAttribute('data-restore-visit', 'party-surcharge');
    host.remove();
  });

  it('draws the restored visit’s own time skeleton in the browser', () => {
    stubApi();
    stashDraft({
      items: [
        { serviceId: GUTTEKLIPP.id, bookedForName: null, bookedForBirthYear: null },
        { serviceId: GUTTEKLIPP.id, bookedForName: null, bookedForBirthYear: null },
      ],
      resourceId: null,
      partyMode: 'sequential',
      startTs: null,
      resolvedResourceId: null,
      partyResourceIds: null,
    });
    location.search = '?resume=1';
    timeSkeleton.all = [];
    render(
      <PackageWizard
        config={resolveBookingConfig({
          ...PARITY_CONFIG,
          screens: { ...PARITY_CONFIG.screens, soonest: true },
        })}
        labels={TEST_LABELS}
        seed={{ services: [GUTTEKLIPP], resources: [SARA], fromTs: NOW }}
        rangeDays={7}
      />
    );
    // The restore skeleton first, then the step's own while the openings
    // load: both the party's shape (no «free soon» row), with the surcharge row.
    expect(timeSkeleton.all.length).toBeGreaterThan(1);
    for (const drawn of timeSkeleton.all) {
      expect(drawn).toMatchObject({ surchargeRow: true, soonest: undefined });
    }
  });

  /** A timed Vipps draft of the given lines (`adult` flags), back behind `?resume=1`. */
  function stashTimedDraft(adults: boolean[]) {
    stashDraft({
      items: adults.map((adult) => ({
        serviceId: GUTTEKLIPP.id,
        bookedForName: null,
        bookedForBirthYear: null,
        adult,
      })),
      resourceId: SARA.id,
      partyMode: 'sequential',
      startTs: osloTs(2, 13),
      resolvedResourceId: SARA.id,
      partyResourceIds: null,
    });
    location.search = '?resume=1';
  }

  function packageWizard(props: Partial<Parameters<typeof PackageWizard>[0]> = {}) {
    return (
      <PackageWizard
        config={resolveBookingConfig(PARITY_CONFIG)}
        labels={TEST_LABELS}
        seed={{ services: [GUTTEKLIPP], resources: [SARA], fromTs: NOW }}
        rangeDays={7}
        {...props}
      />
    );
  }

  it('ships the details form’s guest seats for every count, and the gate names how many', () => {
    stubApi();
    const host = document.createElement('div');
    host.innerHTML = renderToString(packageWizard());
    document.body.append(host);
    const form = host.querySelector(
      '[data-restore-target="details"] [data-testid="restore-skeleton-form"]'
    ) as HTMLElement;
    const guests = [...form.querySelectorAll('[data-testid="restore-skeleton-guest"]')];
    // The lone line's bare fields, then one fieldset per seat of a party of three.
    expect(guests.map((node) => node.tagName)).toEqual(['DIV', 'FIELDSET', 'FIELDSET', 'FIELDSET']);
    expect(guests[0]?.parentElement).toHaveClass(
      'hidden',
      'group-data-[restore-guests=solo]:block'
    );
    // Seat n shows when the gate's list names it.
    expect(guests[1]?.parentElement).toHaveClass('hidden', 'group-data-[restore-guests~=1]:block');
    expect(guests[3]?.parentElement).toHaveClass('hidden', 'group-data-[restore-guests~=3]:block');
    // Between the name and the e-mail, as the form draws them.
    const fields = [...form.children];
    expect(fields.indexOf(guests[0]?.parentElement as Element)).toBe(3);

    // One person per booking: only the lone line's fields.
    const solo = document.createElement('div');
    solo.innerHTML = renderToString(
      packageWizard({
        config: resolveBookingConfig({
          ...PARITY_CONFIG,
          party: { ...PARITY_CONFIG.party, maxPeople: 1 },
        }),
      })
    );
    expect(
      [...solo.querySelectorAll('[data-testid="restore-skeleton-guest"]')].map((n) => n.tagName)
    ).toEqual(['DIV']);
    // A parent with saved children: each seat's row of family chips over its fields.
    const chips = document.createElement('div');
    chips.innerHTML = renderToString(
      packageWizard({
        guardian: {
          firstName: 'Test',
          lastName: 'Forelder',
          email: 'forelder@example.com',
          phone: '+47 400 00 000',
          family: [{ name: 'Barn', birthYear: 2018, personId: 'p1' }],
        },
      })
    );
    const seat = chips.querySelector('[data-testid="restore-skeleton-guest"]');
    expect(seat?.querySelector('.rounded-full')).not.toBeNull();
    expect(guests[0]?.querySelector('.rounded-full')).toBeNull();

    // A grown-up and two children, back from Vipps with their hour.
    stashTimedDraft([true, false, false]);
    host.innerHTML = renderToString(packageWizard());
    const script = host.querySelector('script')?.textContent ?? '';
    expect(new Function(`return ${script}`)()).toBe(true);
    const root = host.querySelector('#booking-wizard');
    expect(root).toHaveAttribute('data-restoring', 'details');
    expect(root).toHaveAttribute('data-restore-guests', '1 2');
    host.remove();
  });

  /**
   * The guest seats the browser's details skeleton reserved, and the
   * fieldsets of the form that replaced it. The skeleton is up for one commit
   * only, so the page React first appends is copied as it lands.
   */
  async function reservedInTheBrowser(adults: boolean[]) {
    stubApi();
    stashTimedDraft(adults);
    const container = document.createElement('div');
    document.body.append(container);
    const landed: Node[] = [];
    const append = container.appendChild.bind(container);
    vi.spyOn(container, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
      landed.push(node.cloneNode(true));
      return append(node);
    });
    const view = render(packageWizard(), { container });
    await screen.findByRole('heading', { name: 'Nesten ferdig!' });
    const skeleton = landed
      .flatMap((node) => (node instanceof Element ? [...node.querySelectorAll('*')] : []))
      .find((node) => node.getAttribute('data-restore-target') === 'details');
    expect(skeleton).toBeDefined();
    const reserved = [
      ...(skeleton?.querySelectorAll('[data-testid="restore-skeleton-guest"]') ?? []),
    ].map((node) => node.tagName);
    const fieldsets = container.querySelectorAll('fieldset').length;
    view.unmount();
    container.remove();
    window.sessionStorage.clear();
    return { reserved, fieldsets };
  }

  it('draws the restored party’s own guest seats in the browser, as many as the form asks', async () => {
    // A grown-up («Voksen», asked nothing) and two children, each in a fieldset.
    expect(await reservedInTheBrowser([true, false, false])).toEqual({
      reserved: ['FIELDSET', 'FIELDSET'],
      fieldsets: 2,
    });
    // A lone child: the bare fields, no fieldset. A lone grown-up: nothing.
    expect(await reservedInTheBrowser([false])).toEqual({ reserved: ['DIV'], fieldsets: 0 });
    expect(await reservedInTheBrowser([true])).toEqual({ reserved: [], fieldsets: 0 });
  });

  it('leaves the server’s step 1 visible when there is nothing to restore', () => {
    stubApi();
    const host = document.createElement('div');
    host.innerHTML = renderToString(wizard());
    document.body.append(host);
    const script = host.querySelector('script')?.textContent ?? '';
    // The script evaluates to its answer: `false` is «ran, nothing to
    // restore», which a script that threw could never produce.
    expect(new Function(`return ${script}`)()).toBe(false);
    expect(host.querySelector('#booking-wizard')).not.toHaveAttribute('data-restoring');
    host.remove();
  });
});
