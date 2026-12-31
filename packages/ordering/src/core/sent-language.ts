/**
 * The language each order key was FIRST sent with. A cart's key outlives a
 * switch to another language, and Medal refuses a key with another body, so a
 * retry after the switch would not find the order already placed.
 *
 * The last `MAX_KEYS` keys (a site has one cart per location), kept where the
 * cart drafts are, and in memory for when storage cannot be used.
 */
const STORAGE_KEY = 'medal-ordering:sent-language';
const MAX_KEYS = 10;

/** `[key, locale]`; no locale for an order sent without one. */
type Sent = [key: string, locale?: string | null];
let memory: Sent[] = [];

function stored(): Sent[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((entry): entry is Sent => Array.isArray(entry)) : [];
  } catch {
    // No storage, or not ours: what this page remembers.
    return [];
  }
}

/** The language `key` was first sent with; `locale` when this is the first time. */
export function firstSentLanguage(key: string, locale?: string): string | undefined {
  const all = [...memory, ...stored()];
  const sent = all.find(([k]) => k === key);
  if (sent) return sent[1] ?? undefined;
  const others = all.filter(([k], i) => all.findIndex(([other]) => other === k) === i);
  memory = [[key, locale] as Sent, ...others].slice(0, MAX_KEYS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Kept in memory.
  }
  return locale;
}
