import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingManageDto } from '../../../src/core/types';
import { ManageBooking } from '../../../src/react/ManageBooking';
import { TEST_LABELS } from '../../support/labels';
import { PARITY_CONFIG } from '../../support/parity-config';

/**
 * What `<ManageBooking>` adds over the moved suite: the defaults it takes from
 * the config, the calendar entry's variants, and the failure paths of its own
 * fetches.
 */

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 9, 5, 13);

function booking(overrides: Partial<BookingManageDto> = {}): BookingManageDto {
  const startTs = NOW + 72 * HOUR;
  return {
    bookingId: 'bk_1',
    status: 'confirmed',
    rescheduledFromId: null,
    startTs,
    endTs: startTs + 30 * 60_000,
    serviceId: 'svc-1',
    serviceName: 'Klipp',
    resourceId: 'res-1',
    resourceName: 'Bjarne',
    bookedForName: null,
    partySequenceId: null,
    amountOre: 49_000,
    cancelWindowHours: 24,
    rescheduleWindowHours: 24,
    canCancel: true,
    canReschedule: true,
    multiServiceVisit: false,
    ...overrides,
  };
}

const Manage = (props: Partial<ComponentProps<typeof ManageBooking>>) => (
  <ManageBooking config={PARITY_CONFIG} labels={TEST_LABELS} booking={booking()} {...props} />
);

const jsonOk = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  fetchMock = vi.fn(async () => jsonOk({ ok: true }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The calendar file behind «Legg til i kalender», unfolded. */
function calendar(): string {
  const href = screen.getByRole('link', { name: 'Legg til i kalender' }).getAttribute('href') ?? '';
  return decodeURIComponent(href.replace(/^data:text\/calendar;charset=utf-8,/, '')).replace(
    /\r\n /g,
    ''
  );
}

describe('ManageBooking — config defaults', () => {
  it('takes the phone, the address and the paths from the config', async () => {
    render(<Manage booking={booking({ canCancel: false, canReschedule: false })} />);

    expect(screen.getByRole('link', { name: /Ring oss for å endre/ })).toHaveAttribute(
      'href',
      'tel:22334455'
    );
    expect(screen.getByText('Torget 1, 0001 Oslo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Se alle timene dine på Min side' })).toHaveAttribute(
      'href',
      '/min-side'
    );
  });

  it('links «book a new time» to the booking path unless told otherwise', () => {
    const { unmount } = render(<Manage booking={booking({ status: 'cancelled' })} />);
    expect(screen.getByRole('link', { name: 'Bestill ny time' })).toHaveAttribute(
      'href',
      '/bestill'
    );
    unmount();

    render(<Manage booking={booking({ status: 'cancelled' })} bookHref="https://example.test/b" />);
    expect(screen.getByRole('link', { name: 'Bestill ny time' })).toHaveAttribute(
      'href',
      'https://example.test/b'
    );
  });

  it('draws no portal link when the site has no portal', () => {
    render(
      <Manage config={{ ...PARITY_CONFIG, paths: { ...PARITY_CONFIG.paths, portal: null } }} />
    );
    expect(screen.queryByRole('link', { name: 'Se alle timene dine på Min side' })).toBeNull();
  });

  it('posts to the tokenless collection path when no action path is given', async () => {
    render(<Manage />);
    fireEvent.click(screen.getByRole('button', { name: 'Avbestill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, avbestill' }));
    await screen.findByRole('link', { name: 'Finn ny time' });
    expect(fetchMock).toHaveBeenCalledWith('/api/booking/manage', expect.anything());
  });
});

describe('ManageBooking — the calendar entry', () => {
  it('publishes a first booking under its own id, with the business name and address', () => {
    render(<Manage booking={booking({ bookedForName: 'Ola' })} siteUrl="https://example.test" />);
    const ics = calendar();
    expect(ics).toContain('METHOD:PUBLISH');
    expect(ics).toContain('UID:bk_1');
    expect(ics).toContain('SEQUENCE:0');
    expect(ics).toContain('SUMMARY:Klipp for Ola hos Salong Demo');
    expect(ics).toContain('LOCATION:Torget 1\\, 0001 Oslo');
    expect(ics).not.toContain('Endre eller avbestill');
    expect(ics).toContain('PRODID:-//Salong Demo//Booking//NO');
    expect(screen.getByRole('link', { name: 'Legg til i kalender' })).toHaveAttribute(
      'download',
      'time.ics'
    );
  });

  it('updates the entry a moved booking was created under, with a root-relative link', () => {
    render(
      <Manage
        booking={booking({ rescheduledFromId: 'bk_0', serviceName: 'Unknown service' })}
        address={null}
        selfManagePath="/bestill/administrer/mt_2"
      />
    );
    const ics = calendar();
    expect(ics).toContain('METHOD:REQUEST');
    expect(ics).toContain('UID:bk_0');
    expect(ics).toContain('SEQUENCE:1');
    expect(ics).toContain('SUMMARY:Time hos Salong Demo');
    expect(ics).toContain('Endre eller avbestill: /bestill/administrer/mt_2');
    expect(ics).not.toContain('LOCATION');
  });
});

describe('ManageBooking — failures', () => {
  it('reads an unnamed route error, or an unreadable body, as an outage', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError('not json');
      },
    });
    render(<Manage phone={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Avbestill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, avbestill' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Noe gikk galt hos oss. Prøv igjen, eller ring oss.'
    );
  });

  it('relays a named route error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'conflict' }),
    });
    render(<Manage phone={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Avbestill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, avbestill' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Timen kan ikke endres nå');
  });

  it('reads a network failure on a mutation as an outage', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    render(<Manage phone={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Avbestill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ja, avbestill' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Noe gikk galt hos oss');
  });

  it('asks for no openings for a booking whose service is gone', () => {
    render(<Manage booking={booking({ serviceId: null })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    expect(screen.getByText(/Vi får ikke hentet ledige tider/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the failure card when the openings cannot be fetched at all', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    render(<Manage />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    expect(await screen.findByText(/Vi får ikke hentet ledige tider/)).toBeInTheDocument();
  });

  it('asks any stylist when none is booked, and takes a body without slots as none', async () => {
    render(<Manage booking={booking({ resourceId: null })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    expect(await screen.findByRole('heading', { name: 'Når passer det?' })).toBeInTheDocument();
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toMatch(/^\/api\/booking\/availability\?service_id=svc-1&/);
    expect(url).not.toContain('resource_id');
  });
});

describe('ManageBooking — after a move', () => {
  it('reschedules and keeps the old address bar when no new token came back', async () => {
    window.history.replaceState(null, '', '/bestill/administrer/mt_old');
    fetchMock.mockImplementation(async (input: unknown) =>
      String(input).includes('availability')
        ? jsonOk({ slots: [{ startTs: NOW + 73 * HOUR, resourceId: 'res-1' }] })
        : jsonOk({ ok: true })
    );
    render(<Manage />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    fireEvent.click(await screen.findByRole('button', { name: /^16:00$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Bekreft endring' }));
    await waitFor(() => expect(screen.getByText(/Timen er flyttet til/)).toBeInTheDocument());
    expect(window.location.pathname).toBe('/bestill/administrer/mt_old');
  });
});

describe('ManageBooking — moving further (screens.manageMoveFurther)', () => {
  const FURTHER_CONFIG = {
    ...PARITY_CONFIG,
    screens: { ...PARITY_CONFIG.screens, manageMoveFurther: true },
  };
  const MOVE_FURTHER = {
    maxAdvanceDays: 21,
    stylists: [
      { id: 'res-1', name: 'Bjarne' },
      { id: 'res-2', name: 'Kari' },
    ],
  };
  /** An Oslo wall-clock instant in October 2026 (CEST). */
  const oslo = (day: number, hour: number) =>
    Date.parse(
      `2026-10-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00+02:00`
    );

  /** Every stylist's openings, or only the one the query locks. */
  const OPENINGS = [
    { startTs: oslo(7, 12), resourceId: 'res-2' },
    { startTs: oslo(7, 12), resourceId: 'res-1' },
    { startTs: oslo(7, 14), resourceId: 'res-2' },
  ];

  beforeEach(() => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = new URL(String(input), 'https://site.example');
      if (url.pathname.endsWith('/availability')) {
        const resource = url.searchParams.get('resource_id');
        return jsonOk({
          slots: OPENINGS.filter((slot) => !resource || slot.resourceId === resource),
        });
      }
      if (url.pathname.endsWith('/schedule')) return jsonOk({ days: [] });
      return jsonOk({ ok: true, manageToken: 'mt_next' });
    });
  });

  const availabilityCalls = () =>
    fetchMock.mock.calls
      .map(([input]) => new URL(String(input), 'https://site.example'))
      .filter((url) => url.pathname.endsWith('/availability'));

  const Further = (props: Partial<ComponentProps<typeof ManageBooking>>) => (
    <Manage config={FURTHER_CONFIG} moveFurther={MOVE_FURTHER} {...props} />
  );

  it('pages the booking window a week at a time, up to max_advance_days', async () => {
    render(<Further />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    await screen.findByRole('heading', { name: 'Når passer det?' });

    // The opening week starts on the day two days before Thursday's
    // appointment, with Bjarne, and runs a week.
    const first = availabilityCalls()[0];
    expect(Number(first.searchParams.get('from_ts'))).toBe(oslo(6, 0));
    expect(Number(first.searchParams.get('to_ts'))).toBe(oslo(13, 0));
    expect(first.searchParams.get('resource_id')).toBe('res-1');

    fireEvent.click(screen.getByRole('button', { name: 'Neste uke' }));
    await waitFor(() => expect(availabilityCalls()).toHaveLength(2));
    const second = availabilityCalls()[1];
    expect(Number(second.searchParams.get('from_ts'))).toBe(oslo(13, 0));
    expect(Number(second.searchParams.get('to_ts'))).toBe(oslo(20, 0));

    // 21 days from Monday 5 October ends with Monday 26 October (in winter
    // time by then: the window is counted in the salon's days, not in hours).
    fireEvent.click(await screen.findByRole('button', { name: 'Neste uke' }));
    await waitFor(() => expect(availabilityCalls()).toHaveLength(3));
    expect(Number(availabilityCalls()[2].searchParams.get('to_ts'))).toBe(
      Date.parse('2026-10-27T00:00:00+01:00')
    );
    expect(await screen.findByRole('button', { name: 'Neste uke' })).toBeDisabled();

    // Back through the same weeks, and from the opening week to today alone.
    fireEvent.click(screen.getByRole('button', { name: 'Forrige uke' }));
    await waitFor(() => expect(availabilityCalls()).toHaveLength(4));
    expect(Number(availabilityCalls()[3].searchParams.get('from_ts'))).toBe(oslo(13, 0));
    fireEvent.click(await screen.findByRole('button', { name: 'Forrige uke' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Forrige uke' }));
    await waitFor(() => expect(availabilityCalls()).toHaveLength(6));
    const today = availabilityCalls()[5];
    expect(Number(today.searchParams.get('from_ts'))).toBe(NOW);
    expect(Number(today.searchParams.get('to_ts'))).toBe(oslo(6, 0));
    expect(await screen.findByRole('button', { name: 'Forrige uke' })).toBeDisabled();
  });

  it('asks every stylist for «Hvem som helst», and moves to the one the hour is with', async () => {
    render(<Further />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    const anyone = await screen.findByRole('button', { name: 'Hvem som helst' });
    expect(screen.getByRole('button', { name: 'Bjarne' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(anyone);
    await waitFor(() => expect(availabilityCalls()).toHaveLength(2));
    expect(availabilityCalls()[1].searchParams.has('resource_id')).toBe(false);

    // 12:00 on Wednesday is free with both: the booked stylist keeps it.
    fireEvent.click(await screen.findByRole('button', { name: /^ons\.? 7/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^12:00$/ }));
    expect(screen.getByText(/hos Bjarne\?$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Velg en annen tid|Velg annen tid/ }));

    // 14:00 is Kari's alone.
    fireEvent.click(await screen.findByRole('button', { name: /^ons\.? 7/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^14:00$/ }));
    expect(screen.getByText(/hos Kari\?$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bekreft endring' }));
    await screen.findByRole('link', { name: 'Se timen' });

    const [, init] = fetchMock.mock.calls.at(-1) as [unknown, { body: string }];
    expect(JSON.parse(init.body)).toEqual({
      action: 'reschedule',
      startTs: oslo(7, 14),
      resourceId: 'res-2',
    });
  });

  it('names no stylist for an hour with one the loader could not name', async () => {
    render(<Further moveFurther={{ ...MOVE_FURTHER, stylists: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hvem som helst' }));
    await waitFor(() => expect(availabilityCalls()).toHaveLength(2));
    fireEvent.click(await screen.findByRole('button', { name: /^ons\.? 7/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^14:00$/ }));
    expect(screen.getByRole('button', { name: 'Bekreft endring' })).toBeInTheDocument();
    expect(screen.queryByText(/hos Kari/)).toBeNull();
  });

  it('keeps the move to the booked stylist exactly as it was', async () => {
    render(<Further />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    fireEvent.click(await screen.findByRole('button', { name: /^ons\.? 7/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^12:00$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Bekreft endring' }));
    await screen.findByRole('link', { name: 'Se timen' });
    const [, init] = fetchMock.mock.calls.at(-1) as [unknown, { body: string }];
    expect(JSON.parse(init.body)).toEqual({ action: 'reschedule', startTs: oslo(7, 12) });
  });

  it('sends a visit with several services to the phone', () => {
    render(
      <Further
        phone="22 33 44 55"
        booking={booking({ canReschedule: false, multiServiceVisit: true })}
      />
    );
    expect(screen.queryByRole('button', { name: 'Endre tidspunkt' })).toBeNull();
    expect(
      screen.getByRole('link', {
        name: 'Denne timen har flere behandlinger – ring oss, så flytter vi den.',
      })
    ).toHaveAttribute('href', 'tel:22334455');
  });

  it('changes nothing with the switch off, even when the loader’s data is passed', async () => {
    render(
      <Manage
        moveFurther={MOVE_FURTHER}
        phone="22 33 44 55"
        booking={booking({ canReschedule: false, multiServiceVisit: true })}
      />
    );
    expect(screen.queryByText(/flere behandlinger/)).toBeNull();
    expect(screen.getByText(/Ring for å endre|Ring oss for å endre/)).toBeInTheDocument();
  });

  it('keeps the one-week window and the booked stylist with the switch off', async () => {
    render(<Manage moveFurther={MOVE_FURTHER} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    await screen.findByRole('heading', { name: 'Når passer det?' });
    expect(screen.queryByRole('button', { name: 'Neste uke' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hvem som helst' })).toBeNull();
    const [call] = availabilityCalls();
    expect(Number(call.searchParams.get('to_ts'))).toBe(NOW + 72 * HOUR + 7 * 24 * HOUR);
    expect(call.searchParams.get('resource_id')).toBe('res-1');
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/schedule'))).toBe(false);
  });

  it('opens on the appointment’s own week when it lies past the window', async () => {
    // The policy read failed (rangeDays 7 stands in) and the booking is 30 days out.
    const startTs = NOW + 30 * 24 * HOUR;
    render(
      <Further
        moveFurther={{ ...MOVE_FURTHER, maxAdvanceDays: null }}
        booking={booking({ startTs, endTs: startTs + 30 * 60_000 })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    await screen.findByRole('heading', { name: 'Når passer det?' });
    const [first] = availabilityCalls();
    const fromTs = Number(first.searchParams.get('from_ts'));
    const toTs = Number(first.searchParams.get('to_ts'));
    expect(fromTs).toBeLessThan(startTs);
    expect(toTs).toBeGreaterThan(startTs);
    expect(toTs - fromTs).toBeGreaterThanOrEqual(6 * 24 * HOUR);
  });

  it('keeps the openings when the chosen stylist is tapped again', async () => {
    render(<Further />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    const bjarne = await screen.findByRole('button', { name: 'Bjarne' });
    await screen.findByRole('button', { name: /^ons\.? 7/i });
    fireEvent.click(bjarne);
    expect(await screen.findByRole('button', { name: /^ons\.? 7/i })).toBeInTheDocument();
    expect(availabilityCalls()).toHaveLength(1);
  });

  it('shows the openings while the opening hours are still on their way', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = new URL(String(input), 'https://site.example');
      if (url.pathname.endsWith('/schedule')) return new Promise(() => {});
      return jsonOk({ slots: OPENINGS.filter((slot) => slot.resourceId === 'res-1') });
    });
    render(<Further />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    fireEvent.click(await screen.findByRole('button', { name: /^ons\.? 7/i }));
    expect(await screen.findByRole('button', { name: /^12:00$/ })).toBeInTheDocument();
  });

  it('still shows the openings when the opening hours cannot be fetched', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = new URL(String(input), 'https://site.example');
      if (url.pathname.endsWith('/schedule')) throw new TypeError('offline');
      return jsonOk({ slots: OPENINGS.filter((slot) => slot.resourceId === 'res-1') });
    });
    render(<Further />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    fireEvent.click(await screen.findByRole('button', { name: /^ons\.? 7/i }));
    expect(await screen.findByRole('button', { name: /^12:00$/ })).toBeInTheDocument();
  });
});

describe('ManageBooking — moving further, out of order', () => {
  it('keeps the newest week when an older answer lands after it', async () => {
    const config = {
      ...PARITY_CONFIG,
      screens: { ...PARITY_CONFIG.screens, manageMoveFurther: true },
    };
    let releaseFirst: (value: unknown) => void = () => {};
    let call = 0;
    fetchMock.mockImplementation(async (input: unknown) => {
      if (!String(input).includes('/availability')) return jsonOk({ days: [] });
      call += 1;
      if (call === 1) return jsonOk({ slots: [] });
      // The second week's answer is held back until the third one has landed.
      if (call === 2) {
        return new Promise((resolve) => {
          releaseFirst = resolve;
        });
      }
      return jsonOk({
        slots: [{ startTs: Date.parse('2026-10-21T10:00:00+02:00'), resourceId: 'res-1' }],
      });
    });
    render(<Manage config={config} moveFurther={{ maxAdvanceDays: 60, stylists: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neste uke' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neste uke' }));
    expect(await screen.findByRole('button', { name: /^10:00$/ })).toBeInTheDocument();

    await act(async () => {
      releaseFirst(
        jsonOk({
          slots: [{ startTs: Date.parse('2026-10-14T09:00:00+02:00'), resourceId: 'res-1' }],
        })
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByRole('button', { name: /^10:00$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^09:00$/ })).toBeNull();
  });

  const FURTHER = {
    ...PARITY_CONFIG,
    screens: { ...PARITY_CONFIG.screens, manageMoveFurther: true },
  };
  /** A Wednesday-morning opening in the third week. */
  const LATE_SLOT = {
    slots: [{ startTs: Date.parse('2026-10-21T10:00:00+02:00'), resourceId: 'res-1' }],
  };

  it('drops an older week whose opening hours, or whose failure, land late', async () => {
    let releaseSchedule: (value: unknown) => void = () => {};
    let rejectAvailability: (reason: unknown) => void = () => {};
    let call = 0;
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input);
      call += 1;
      // Opening week: its hours are held back past the next page's load.
      if (call <= 2) {
        if (url.includes('/schedule')) {
          return new Promise((resolve) => {
            releaseSchedule = resolve;
          });
        }
        return jsonOk({ slots: [] });
      }
      // Second week: the openings fail, but only after the third week asked.
      if (call <= 4) {
        if (url.includes('/schedule')) return jsonOk({ days: [] });
        return new Promise((_, reject) => {
          rejectAvailability = reject;
        });
      }
      return url.includes('/schedule') ? jsonOk({ days: [] }) : jsonOk(LATE_SLOT);
    });
    render(<Manage config={FURTHER} moveFurther={{ maxAdvanceDays: 60, stylists: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    await waitFor(() => expect(call).toBe(2));
    fireEvent.click(await screen.findByRole('button', { name: 'Neste uke' }));
    await waitFor(() => expect(call).toBe(4));
    fireEvent.click(await screen.findByRole('button', { name: 'Neste uke' }));
    await waitFor(() => expect(call).toBe(6));

    await act(async () => {
      releaseSchedule(jsonOk({ days: [] }));
      rejectAvailability(new TypeError('offline'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await screen.findByRole('button', { name: /^10:00$/ })).toBeInTheDocument();
    expect(screen.queryByText(/Vi får ikke hentet ledige tider/)).toBeNull();
  });

  it('drops an older week whose openings body lands after the next week was asked', async () => {
    let releaseBody: (value: unknown) => void = () => {};
    let availability = 0;
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).includes('/schedule')) return jsonOk({ days: [] });
      availability += 1;
      if (availability === 1) {
        // Headers in at once, the body held back.
        return {
          ok: true,
          status: 200,
          json: () =>
            new Promise((resolve) => {
              releaseBody = resolve;
            }),
        };
      }
      return jsonOk({ slots: [] });
    });
    render(<Manage config={FURTHER} moveFurther={{ maxAdvanceDays: 60, stylists: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Neste uke' }));
    await waitFor(() => expect(availability).toBe(2));

    await act(async () => {
      releaseBody({
        // An hour that falls inside the week now on screen, so it would show there.
        slots: [{ startTs: Date.parse('2026-10-14T12:00:00+02:00'), resourceId: 'res-1' }],
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // The stale hour would make Wednesday 14 a day to pick, and its 12:00 a time.
    const wednesday = screen.queryByRole('button', { name: /^ons\.? 14/i });
    expect(wednesday === null || wednesday.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: /^12:00$/ })).toBeNull();
  });

  it('reads a refused or empty opening-hours answer as unknown hours', async () => {
    let schedules = 0;
    fetchMock.mockImplementation(async (input: unknown) => {
      if (!String(input).includes('/schedule')) return jsonOk(LATE_SLOT);
      schedules += 1;
      return schedules === 1 ? { ok: false, status: 503, json: async () => ({}) } : jsonOk({});
    });
    render(<Manage config={FURTHER} moveFurther={{ maxAdvanceDays: 60, stylists: [] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Endre tidspunkt' }));
    await screen.findByRole('heading', { name: 'Når passer det?' });
    fireEvent.click(await screen.findByRole('button', { name: 'Neste uke' }));
    await waitFor(() => expect(schedules).toBe(2));
    expect(await screen.findByRole('heading', { name: 'Når passer det?' })).toBeInTheDocument();
    expect(screen.queryByText(/Vi får ikke hentet ledige tider/)).toBeNull();
  });
});
