import { ATTEMPT_TTL_MS, attemptStorageKey } from './attempt-store';
import { DRAFT_MAX_AGE_MS, draftStorageKey } from './draft-store';

/**
 * The screen the booking wizard's mount effect is about to restore:
 * - `confirmation` — a remembered confirmation;
 * - `pending` — a submission still owed an answer. Its replay lands on the
 *   confirmation when the booking went through, but on the wizard when it
 *   fails or is refused, so this names no screen: the skeleton is a neutral
 *   block either can replace, not a confirmation that may never come;
 * - `details` — a Vipps draft (behind `?resume=1`) that had a time picked;
 * - `when` — a Vipps draft without one, or one the restore must re-time;
 * - `null` — nothing to restore.
 *
 * `details` is a prediction from storage alone. The draft's lines past
 * `party.maxPeople` are checked here (they cost the draft its time, so it
 * lands on `when`); the rest of `fitDraft` and `restoreExtras` need the
 * catalogue — a service's `maxPerBooking` lowered, a second grown-up with
 * the adult stepper off, an extra retired since — and still land on `when`
 * after a `details` skeleton. Those are rare (the site changed during one
 * Vipps round trip) and accepted.
 */
export type RestoreTarget = 'confirmation' | 'pending' | 'details' | 'when';

/**
 * The shape of the visit a `when` restore draws, which the time step's
 * skeleton follows: one person or a party (the «free soon» row is a single
 * visit's), with or without the weekend-surcharge row.
 */
export type RestoreVisit = 'one' | 'party' | 'one-surcharge' | 'party-surcharge';

/** What the gate needs from the site to predict the screen and its shape. */
export interface RestoreShape {
  /** `party.maxPeople`: a draft with more lines loses its time (`fitDraft`). */
  maxPeople: number;
  /** The bookable services with a weekend surcharge, by id. */
  surcharged: readonly string[];
}

/**
 * What this tab's storage holds for the booking wizard's mount effect to
 * restore — a confirmation, a submission still owed an answer, or (behind
 * `?resume=1`) a Vipps draft — read WITHOUT consuming or minting anything, as
 * the screen it will land on (`RestoreTarget`), so the skeleton held up in
 * the meantime can have that screen's shape.
 *
 * It mirrors the mount effect's own order and rules (the attempt TTL, the
 * draft's 30-minute window and its future-stamp refusal, a link — «Bestill
 * igjen» or any deep-link parameter, which is what `prefilled` means —
 * outranking a stored confirmation) so the gate is up exactly when the
 * screen is about to change.
 *
 * SELF-CONTAINED ON PURPOSE: its source is inlined as a script by
 * `restoreGateScript`, so it may reference nothing but its arguments and
 * browser globals. Only the storage reads are guarded; anything else that
 * throws (a stray module reference) surfaces in the tests instead of
 * silently reading as «nothing to restore».
 */
export function restoreTargetInStorage(
  attemptKey: string,
  attemptTtlMs: number,
  draftKey: string,
  draftMaxAgeMs: number,
  prefilled: boolean,
  resuming: boolean,
  maxPeople = Number.POSITIVE_INFINITY
): RestoreTarget | null {
  const read = (key: string): Record<string, unknown> | null => {
    try {
      const value = JSON.parse(window.sessionStorage.getItem(key) || 'null');
      return value !== null && typeof value === 'object' ? value : null;
    } catch {
      return null;
    }
  };
  const now = Date.now();
  const attempt = read(attemptKey);
  const live =
    attempt !== null &&
    typeof attempt.nonce === 'string' &&
    typeof attempt.at === 'number' &&
    now - attempt.at <= attemptTtlMs;
  if (live && attempt.pending !== undefined) return 'pending';
  // A link outranks a stored confirmation — the mount effect forgets it and
  // carries on — so only an unlinked visit is about to show one.
  if (live && attempt.confirmed !== undefined && !prefilled) return 'confirmation';
  if (!resuming) return null;
  const draft = read(draftKey);
  if (draft === null || typeof draft.savedAt !== 'number') return null;
  const age = now - draft.savedAt;
  if (age < 0 || age > draftMaxAgeMs || !Array.isArray(draft.items) || draft.items.length === 0) {
    return null;
  }
  // A draft with its time comes back on the details step; without, on the
  // times — and so does one with more lines than a party may have now, which
  // `fitDraft` trims and re-times.
  return typeof draft.startTs === 'number' && draft.items.length <= maxPeople ? 'details' : 'when';
}

/**
 * The shape of the visit in this tab's Vipps draft (`RestoreVisit`), for the
 * skeleton of a `when` restore: a party when more than one of its lines fits
 * `maxPeople`, and the surcharge row when one of those lines' services (or
 * extras) is in `surcharged`. Read without consuming anything.
 *
 * SELF-CONTAINED ON PURPOSE, like `restoreTargetInStorage`: the gate script
 * inlines its source.
 */
export function restoreVisitInStorage(
  draftKey: string,
  maxPeople: number,
  surcharged: readonly string[]
): RestoreVisit {
  let items: unknown[] = [];
  try {
    const draft = JSON.parse(window.sessionStorage.getItem(draftKey) || 'null');
    if (draft !== null && typeof draft === 'object' && Array.isArray(draft.items)) {
      items = draft.items.slice(0, maxPeople);
    }
  } catch {
    // Unreadable: the plainest shape.
  }
  const surcharge = items.some((item) => {
    if (item === null || typeof item !== 'object') return false;
    const line = item as { serviceId?: unknown; extraServiceIds?: unknown };
    const ids = [line.serviceId].concat(
      Array.isArray(line.extraServiceIds) ? line.extraServiceIds : []
    );
    return ids.some((id) => typeof id === 'string' && surcharged.indexOf(id) !== -1);
  });
  return `${items.length > 1 ? 'party' : 'one'}${surcharge ? '-surcharge' : ''}` as RestoreVisit;
}

/** Whether there is anything to restore at all (`restoreTargetInStorage` is not `null`). */
export function restorePendingInStorage(
  attemptKey: string,
  attemptTtlMs: number,
  draftKey: string,
  draftMaxAgeMs: number,
  prefilled: boolean,
  resuming: boolean
): boolean {
  return (
    restoreTargetInStorage(
      attemptKey,
      attemptTtlMs,
      draftKey,
      draftMaxAgeMs,
      prefilled,
      resuming
    ) !== null
  );
}

/**
 * The same check, as the script the SERVER's HTML carries.
 *
 * The server cannot see this tab's storage, so it always renders step 1 — and
 * hydration must match it. This runs while the HTML is parsed, before first
 * paint, and marks the wizard root `data-restoring="<target>"` when there is
 * something to restore; CSS then hides step 1 behind that screen's skeleton
 * until React takes over.
 * If React never takes over, a timer lifts the mark after
 * `RESTORE_FALLBACK_MS`. The expression evaluates to the check's answer, which is what lets a test
 * tell «nothing to restore» from «the script broke».
 */
/** How long the pre-hydration gate may hide step 1 before it gives up. */
export const RESTORE_FALLBACK_MS = 10_000;

/** The characters that can end or bend an inline `<script>` from inside a string literal. */
const SCRIPT_UNSAFE: Readonly<Record<string, string>> = {
  '<': '\\u003C',
  '>': '\\u003E',
  '/': '\\u002F',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/**
 * A value as a JavaScript literal that is safe INSIDE an HTML `<script>`.
 *
 * `JSON.stringify` alone is a valid literal but not a safe one: a root id
 * holding `</script>` would end the element mid-string, and U+2028/U+2029 end
 * a line in older parsers. Escaping them as `\uXXXX` keeps the value exactly
 * the same once the script runs — the storage keys and ids this site passes
 * contain none of them, so the emitted script is unchanged for them.
 */
function scriptLiteral(value: unknown): string {
  return JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (char) => SCRIPT_UNSAFE[char]);
}

function restoreGateScript(
  namespace: string,
  rootId: string,
  prefilled: boolean,
  resuming: boolean,
  shape?: RestoreShape
): string {
  const draftKey = draftStorageKey(namespace);
  const args = [
    attemptStorageKey(namespace),
    ATTEMPT_TTL_MS,
    draftKey,
    DRAFT_MAX_AGE_MS,
    prefilled,
    resuming,
    ...(shape ? [shape.maxPeople] : []),
  ].map(scriptLiteral);
  const id = scriptLiteral(rootId);
  // A `when` restore also names its visit's shape (`data-restore-visit`), for
  // the time skeleton to follow.
  const visit = shape
    ? `if(t==='when')r.setAttribute('data-restore-visit',(${restoreVisitInStorage.toString()})(${[draftKey, shape.maxPeople, shape.surcharged].map(scriptLiteral).join(',')}));`
    : '';
  // The fallback: if React has not taken the root over (`data-hydrated`)
  // within RESTORE_FALLBACK_MS — a script error, a stalled bundle — step 1 is
  // shown again rather than a skeleton for ever.
  return `(function(){var t=(${restoreTargetInStorage.toString()})(${args.join(',')});var on=t!==null;if(on){var r=document.getElementById(${id});if(r){r.setAttribute('data-restoring',t);${visit}setTimeout(function(){var n=document.getElementById(${id});if(n&&!n.hasAttribute('data-hydrated'))n.removeAttribute('data-restoring')},${RESTORE_FALLBACK_MS})}}return on})()`;
}

export interface RestoreGate {
  restorePendingInStorage: typeof restorePendingInStorage;
  restoreTargetInStorage: typeof restoreTargetInStorage;
  restoreVisitInStorage: typeof restoreVisitInStorage;
  /** `shape` lets the script predict the screen and the visit's shape more closely. */
  restoreGateScript(
    rootId: string,
    prefilled: boolean,
    resuming: boolean,
    shape?: RestoreShape
  ): string;
}

/** The gate for the stores under `namespace` (see `createStores`). */
export function createRestoreGate(namespace: string): RestoreGate {
  return {
    restorePendingInStorage,
    restoreTargetInStorage,
    restoreVisitInStorage,
    restoreGateScript: (rootId, prefilled, resuming, shape) =>
      restoreGateScript(namespace, rootId, prefilled, resuming, shape),
  };
}
