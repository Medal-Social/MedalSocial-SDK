/**
 * The owner of a record made while logged in as somebody the page could not
 * read: not a guest's, and no longer known whose.
 */
export const UNREAD_ACCOUNT = '?';

/** Whether a marker names one account: neither a guest nor a login nobody could read. */
export function isKnownAccount(marker: string | null): marker is string {
  return marker !== null && marker !== UNREAD_ACCOUNT;
}

/** Whether a record is the visitor's own. An `UNREAD_ACCOUNT` one is nobody's: two can differ. */
export function ownsRecord(owner: string | null, account: string | null): boolean {
  return owner === account && owner !== UNREAD_ACCOUNT;
}

/** Whether a record may be the visitor's: only two known, different accounts rule it out. */
export function mayOwnRecord(owner: string | null, account: string | null): boolean {
  return owner === account || !isKnownAccount(owner) || !isKnownAccount(account);
}

/**
 * Whose a stored attempt, draft or «book again» name is: a short marker of
 * the account's `contactId`, which no change of address or phone moves, or
 * `null` for a guest. (An address is marked too, to know a guest by.) Kept beside the record so a
 * wizard opened by another account in the same tab — a shared tablet, a
 * session that ran out — can tell the record is not theirs.
 *
 * A comparison key and nothing more (cyrb53, 53 bits): it is NOT a
 * cryptographic hash and hides nothing. It is synchronous because the restore
 * runs before the first paint, where Web Crypto cannot answer.
 */
export function accountMarker(id: string | null | undefined): string | null {
  const value = id?.trim().toLowerCase();
  if (!value) return null;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
