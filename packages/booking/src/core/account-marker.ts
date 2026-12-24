/**
 * The owner of a record made while logged in as somebody the page could not
 * read (a profile that failed, or one without an address): not a guest's, and
 * no longer known whose.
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

/**
 * Whose a stored attempt, draft or «book again» name is: a short marker of
 * the account's address, or `null` for a guest. Kept beside the record so a
 * wizard opened by another account in the same tab — a shared tablet, a
 * session that ran out — can tell the record is not theirs.
 *
 * A comparison key and nothing more (cyrb53, 53 bits): it is NOT a
 * cryptographic hash and hides nothing. It is synchronous because the restore
 * runs before the first paint, where Web Crypto cannot answer.
 */
export function accountMarker(email: string | null | undefined): string | null {
  const address = email?.trim().toLowerCase();
  if (!address) return null;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let index = 0; index < address.length; index += 1) {
    const code = address.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
