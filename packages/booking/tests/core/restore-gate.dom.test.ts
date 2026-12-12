import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRestoreGate,
  RESTORE_FALLBACK_MS,
  RESTORE_GUESTS_MAX,
  restoreGuestsInStorage,
  restorePendingInStorage,
  restoreTargetInStorage,
  restoreVisitInStorage,
} from '../../src/core/restore-gate';
import { PARITY_CONFIG } from '../support/parity-config';

const { restoreGateScript } = createRestoreGate(PARITY_CONFIG.storageNamespace);

/**
 * The check is shipped as SOURCE (`toString()`) inside the server's HTML, so it
 * must work with no module scope at all. Rebuilt from its own text here — the
 * way the browser gets it — and asked both ways: a copy that leaned on an
 * import would throw, or answer wrongly, on at least one side.
 */
const detached = new Function(`return (${restoreTargetInStorage.toString()})`)() as (
  ...args: Parameters<typeof restoreTargetInStorage>
) => ReturnType<typeof restoreTargetInStorage>;
const detachedVisit = new Function(`return (${restoreVisitInStorage.toString()})`)() as (
  ...args: Parameters<typeof restoreVisitInStorage>
) => ReturnType<typeof restoreVisitInStorage>;

const detachedGuests = new Function(`return (${restoreGuestsInStorage.toString()})`)() as (
  ...args: Parameters<typeof restoreGuestsInStorage>
) => ReturnType<typeof restoreGuestsInStorage>;

const ATTEMPT = 'test:attempt';
const DRAFT = 'test:draft';
const TTL = 60_000;
const MAX_AGE = 30_000;
const NOW = 1_000_000;

/** Whether there is anything to restore, from the detached copy. */
function ask(prefilled = false, resuming = false) {
  return detached(ATTEMPT, TTL, DRAFT, MAX_AGE, prefilled, resuming) !== null;
}
/** The screen it would restore, from the detached copy. */
function target(prefilled = false, resuming = false) {
  return detached(ATTEMPT, TTL, DRAFT, MAX_AGE, prefilled, resuming);
}

beforeEach(() => {
  window.sessionStorage.clear();
  Date.now = () => NOW;
});

const realNow = Date.now;
afterEach(() => {
  Date.now = realNow;
});

describe('restoreTargetInStorage, detached from its module', () => {
  it('says no for an empty tab', () => {
    expect(ask()).toBe(false);
    expect(ask(false, true)).toBe(false);
  });

  it('says yes for a stored confirmation, unless a rebook link outranks it', () => {
    window.sessionStorage.setItem(ATTEMPT, JSON.stringify({ nonce: 'n', at: NOW, confirmed: {} }));
    expect(ask()).toBe(true);
    expect(ask(true)).toBe(false);
  });

  it('looks past a confirmation a link outranks, to a Vipps draft behind it', () => {
    window.sessionStorage.setItem(ATTEMPT, JSON.stringify({ nonce: 'n', at: NOW, confirmed: {} }));
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW - 1000, items: [{}] }));
    expect(ask(true, true)).toBe(true);
    expect(ask(true, false)).toBe(false);
  });

  it('says yes for a pending attempt, rebook link or not', () => {
    window.sessionStorage.setItem(ATTEMPT, JSON.stringify({ nonce: 'n', at: NOW, pending: {} }));
    expect(ask(true)).toBe(true);
  });

  it('ignores an attempt past its TTL, or one without a nonce', () => {
    window.sessionStorage.setItem(
      ATTEMPT,
      JSON.stringify({ nonce: 'n', at: NOW - TTL - 1, confirmed: {} })
    );
    expect(ask()).toBe(false);
    window.sessionStorage.setItem(ATTEMPT, JSON.stringify({ at: NOW, confirmed: {} }));
    expect(ask()).toBe(false);
  });

  it('says yes for a fresh draft only behind ?resume=1', () => {
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW - 1000, items: [{}] }));
    expect(ask(false, true)).toBe(true);
    expect(ask(false, false)).toBe(false);
  });

  it('refuses a stale, future-stamped or empty draft', () => {
    window.sessionStorage.setItem(
      DRAFT,
      JSON.stringify({ savedAt: NOW - MAX_AGE - 1, items: [{}] })
    );
    expect(ask(false, true)).toBe(false);
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW + 1, items: [{}] }));
    expect(ask(false, true)).toBe(false);
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW, items: [] }));
    expect(ask(false, true)).toBe(false);
  });

  it('names the screen it will land on, so the skeleton can take its shape', () => {
    expect(target()).toBeNull();
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW - 1000, items: [{}] }));
    expect(target(false, true)).toBe('when');
    window.sessionStorage.setItem(
      DRAFT,
      JSON.stringify({ savedAt: NOW - 1000, items: [{}], startTs: NOW + 86_400_000 })
    );
    expect(target(false, true)).toBe('details');
    window.sessionStorage.setItem(ATTEMPT, JSON.stringify({ nonce: 'n', at: NOW, confirmed: {} }));
    expect(target(false, true)).toBe('confirmation');
    // A replay still owed an answer may land on either screen: named as such.
    window.sessionStorage.setItem(ATTEMPT, JSON.stringify({ nonce: 'n', at: NOW, pending: {} }));
    expect(target(true, true)).toBe('pending');
  });

  it('predicts the times for a draft with more lines than a party may have now', () => {
    const timed = (lines: number) =>
      window.sessionStorage.setItem(
        DRAFT,
        JSON.stringify({
          savedAt: NOW - 1000,
          items: Array.from({ length: lines }, () => ({})),
          startTs: NOW + 86_400_000,
        })
      );
    timed(2);
    expect(detached(ATTEMPT, TTL, DRAFT, MAX_AGE, false, true, 2)).toBe('details');
    // `fitDraft` leaves the third line out, and the hour goes with it.
    timed(3);
    expect(detached(ATTEMPT, TTL, DRAFT, MAX_AGE, false, true, 2)).toBe('when');
    // Without the limit (the boolean check), any count is the details step.
    expect(detached(ATTEMPT, TTL, DRAFT, MAX_AGE, false, true)).toBe('details');
  });

  it('agrees with restorePendingInStorage, which says whether there is anything at all', () => {
    expect(restorePendingInStorage(ATTEMPT, TTL, DRAFT, MAX_AGE, false, true)).toBe(false);
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW - 1000, items: [{}] }));
    expect(restorePendingInStorage(ATTEMPT, TTL, DRAFT, MAX_AGE, false, true)).toBe(true);
  });

  it('reads garbage in storage as nothing to restore', () => {
    window.sessionStorage.setItem(ATTEMPT, '{not json');
    window.sessionStorage.setItem(DRAFT, '"a string"');
    expect(ask(false, true)).toBe(false);
  });
});

describe('restoreVisitInStorage, detached from its module', () => {
  /** The detached copy's answer, which the module's own copy must agree with. */
  const visit = (maxPeople = 3, surcharged: string[] = ['svc-weekend']) => {
    const answer = detachedVisit(DRAFT, maxPeople, surcharged);
    expect(restoreVisitInStorage(DRAFT, maxPeople, surcharged)).toBe(answer);
    return answer;
  };
  const draft = (items: unknown) =>
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW, items }));

  it('reads one person, plainly, from an empty or unreadable tab', () => {
    expect(visit()).toBe('one');
    window.sessionStorage.setItem(DRAFT, '{not json');
    expect(visit()).toBe('one');
    draft('not a list');
    expect(visit()).toBe('one');
  });

  it('says a party when more than one line fits the limit', () => {
    draft([{ serviceId: 'a' }, { serviceId: 'b' }]);
    expect(visit()).toBe('party');
    expect(visit(1)).toBe('one');
  });

  it('adds the surcharge row for a surcharged service or extra on a line that fits', () => {
    draft([{ serviceId: 'svc-weekend' }]);
    expect(visit()).toBe('one-surcharge');
    draft([null, { serviceId: 'a', extraServiceIds: ['svc-weekend'] }]);
    expect(visit()).toBe('party-surcharge');
    // The surcharged line is the one `fitDraft` leaves out.
    draft([{ serviceId: 'a', extraServiceIds: 'nope' }, { serviceId: 'svc-weekend' }]);
    expect(visit(1)).toBe('one');
  });
});

describe('restoreGuestsInStorage, detached from its module', () => {
  /** The detached copy's answer, which the module's own copy must agree with. */
  const guests = (maxPeople = 3, family: string[] | null = null) => {
    const answer = detachedGuests(DRAFT, maxPeople, family);
    expect(restoreGuestsInStorage(DRAFT, maxPeople, family)).toBe(answer);
    return answer;
  };
  const draft = (items: unknown) =>
    window.sessionStorage.setItem(DRAFT, JSON.stringify({ savedAt: NOW, items }));
  const child = (personId?: string) => ({ serviceId: 'a', adult: false, personId });
  const adult = { serviceId: 'a', adult: true };

  it('reserves nothing for an empty or unreadable tab', () => {
    expect(guests()).toBe(0);
    window.sessionStorage.setItem(DRAFT, '{not json');
    expect(guests()).toBe(0);
    draft('not a list');
    expect(guests()).toBe(0);
  });

  it('asks a lone child line bare, and a party’s children each in a fieldset', () => {
    draft([child()]);
    expect(guests()).toBe('solo');
    draft([child(), child()]);
    expect(guests()).toBe(2);
    // Only the lines that fit the party.
    expect(guests(1)).toBe('solo');
  });

  it('asks nothing of the first grown-up, but asks the second again (`adult:2`)', () => {
    draft([adult]);
    expect(guests()).toBe(0);
    draft([adult, child()]);
    expect(guests()).toBe(1);
    draft([adult, adult]);
    expect(guests()).toBe(1);
    draft([adult, adult, child()]);
    expect(guests()).toBe(2);
  });

  it('seats every line of a draft without adult flags as a child', () => {
    draft([{ serviceId: 'a' }, { serviceId: 'a', adult: true }]);
    expect(guests()).toBe(2);
    draft([null]);
    expect(guests()).toBe('solo');
  });

  it('leaves a logged-in parent’s saved child out, once per child', () => {
    draft([child('p1'), child('p2')]);
    expect(guests(3, ['p1', 'p2'])).toBe(0);
    expect(guests(3, ['p1'])).toBe(1);
    // Nobody logged in: their chairs wait as guests.
    expect(guests(3, null)).toBe(2);
    // The same child twice: the second line keeps its guest chair.
    draft([child('p1'), child('p1'), adult]);
    expect(guests(3, ['p1'])).toBe(1);
    // A grown-up's line is never a saved child's.
    draft([adult, { ...adult, personId: 'p1' }]);
    expect(guests(3, ['p1'])).toBe(1);
    // … nor, in a draft without flags, one marked grown-up.
    draft([{ serviceId: 'a', adult: true, personId: 'p1' }, { serviceId: 'a' }]);
    expect(guests(3, ['p1'])).toBe(2);
  });
});

describe('restoreGateScript', () => {
  it('names a details restore’s guest seats when the site passes its shape', () => {
    const root = document.createElement('div');
    root.id = 'gate-root';
    document.body.append(root);
    const timed = (items: unknown[]) =>
      window.sessionStorage.setItem(
        'demo:booking:draft',
        JSON.stringify({ savedAt: NOW, items, startTs: NOW + 86_400_000 })
      );
    const run = (shape?: Parameters<typeof restoreGateScript>[3]) =>
      new Function(`return ${restoreGateScript('gate-root', false, true, shape)}`)();
    const line = (personId?: string) => ({ serviceId: 'a', adult: false, personId });

    timed([line('p1'), line(), line()]);
    expect(run({ maxPeople: 3, surcharged: [], family: ['p1'] })).toBe(true);
    expect(root).toHaveAttribute('data-restoring', 'details');
    expect(root).toHaveAttribute('data-restore-guests', '1 2');
    expect(root).not.toHaveAttribute('data-restore-visit');

    timed([line()]);
    run({ maxPeople: 3, surcharged: [] });
    expect(root).toHaveAttribute('data-restore-guests', 'solo');

    // A lone grown-up is asked nothing: an empty list.
    timed([{ serviceId: 'a', adult: true }]);
    run({ maxPeople: 3, surcharged: [] });
    expect(root).toHaveAttribute('data-restore-guests', '');

    // A party past the server's copy reserves as many as it ships.
    const many = RESTORE_GUESTS_MAX + 2;
    timed(Array.from({ length: many }, () => line()));
    run({ maxPeople: many, surcharged: [] });
    expect(root).toHaveAttribute(
      'data-restore-guests',
      Array.from({ length: RESTORE_GUESTS_MAX }, (_, index) => index + 1).join(' ')
    );

    // A `when` restore, or no shape: no guest attribute.
    root.removeAttribute('data-restore-guests');
    timed([line(), line(), line()]);
    run({ maxPeople: 2, surcharged: [] });
    expect(root).toHaveAttribute('data-restoring', 'when');
    expect(root).not.toHaveAttribute('data-restore-guests');
    run();
    expect(root).toHaveAttribute('data-restoring', 'details');
    expect(root).not.toHaveAttribute('data-restore-guests');
    root.remove();
  });

  it('names a time restore’s visit shape when the site passes its shape', () => {
    const root = document.createElement('div');
    root.id = 'gate-root';
    document.body.append(root);
    window.sessionStorage.setItem(
      'demo:booking:draft',
      JSON.stringify({
        savedAt: NOW,
        items: [{ serviceId: 'svc-weekend' }, { serviceId: 'a' }, { serviceId: 'b' }],
        startTs: NOW + 86_400_000,
      })
    );
    const shape = { maxPeople: 2, surcharged: ['svc-weekend'] };
    expect(new Function(`return ${restoreGateScript('gate-root', false, true, shape)}`)()).toBe(
      true
    );
    // Three lines past a limit of two: re-timed, as a party with the surcharge.
    expect(root).toHaveAttribute('data-restoring', 'when');
    expect(root).toHaveAttribute('data-restore-visit', 'party-surcharge');

    root.removeAttribute('data-restore-visit');
    // Without the shape, the old prediction and no visit attribute.
    new Function(restoreGateScript('gate-root', false, true))();
    expect(root).toHaveAttribute('data-restoring', 'details');
    expect(root).not.toHaveAttribute('data-restore-visit');
    root.remove();
  });

  it('evaluates to the check’s answer and marks the root only when it is yes', () => {
    const root = document.createElement('div');
    root.id = 'gate-root';
    document.body.append(root);
    const run = () => new Function(`return ${restoreGateScript('gate-root', false, false)}`)();

    expect(run()).toBe(false);
    expect(root).not.toHaveAttribute('data-restoring');

    window.sessionStorage.setItem(
      'demo:booking:attempt',
      JSON.stringify({ nonce: 'n', at: NOW, confirmed: {} })
    );
    expect(run()).toBe(true);
    // Named by the screen it restores, so CSS shows that screen's skeleton.
    expect(root).toHaveAttribute('data-restoring', 'confirmation');
    root.remove();
  });
});

describe('restoreGateScript fallback', () => {
  function markedRoot() {
    window.sessionStorage.setItem(
      'demo:booking:attempt',
      JSON.stringify({ nonce: 'n', at: NOW, confirmed: {} })
    );
    const root = document.createElement('div');
    root.id = 'gate-root';
    document.body.append(root);
    new Function(restoreGateScript('gate-root', false, false))();
    expect(root).toHaveAttribute('data-restoring');
    return root;
  }

  afterEach(() => {
    vi.useRealTimers();
    document.getElementById('gate-root')?.remove();
  });

  it('shows step 1 again if React never takes the root over', () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const root = markedRoot();

    vi.advanceTimersByTime(RESTORE_FALLBACK_MS - 1);
    expect(root).toHaveAttribute('data-restoring');
    vi.advanceTimersByTime(1);
    expect(root).not.toHaveAttribute('data-restoring');
  });

  it('stands down once React has hydrated the root', () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const root = markedRoot();
    // React's gate is still up (a replay in flight): the mark is React's now.
    root.setAttribute('data-hydrated', '');

    vi.advanceTimersByTime(RESTORE_FALLBACK_MS);
    expect(root).toHaveAttribute('data-restoring');
  });
});
