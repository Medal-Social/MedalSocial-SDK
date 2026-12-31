import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PlaceOrderRequest } from '../../src/core/checkout';

const REQUEST: PlaceOrderRequest = {
  channel: 'takeaway',
  lines: [{ product_id: 'water', quantity: 1, option_ids: [] }],
  customer: { name: 'Kari', phone: '91234567' },
  preferences: { cutlery: true },
  payment_method: 'pay_at_counter',
};
const bodies: PlaceOrderRequest[] = [];

/** A page of its own: nothing remembered but what is in storage. */
async function page() {
  vi.resetModules();
  const { placeOrder } = await import('../../src/core/client');
  return (idempotencyKey: string, locale?: string) =>
    placeOrder({ url: '/o', request: { ...REQUEST, locale }, idempotencyKey });
}
const languages = () => bodies.map((body) => body.locale);

beforeEach(() => {
  window.localStorage.clear();
  bodies.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      throw new TypeError('offline');
    })
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('sends a retry after a language switch with the same body as the first try', async () => {
  await (await page())('cart-1', 'nb');
  await (await page())('cart-1', 'en');
  expect(bodies[1]).toEqual(bodies[0]);
  expect(languages()).toEqual(['nb', 'nb']);
});

it('sends a changed cart, which has a new key, in the language it is ordered in', async () => {
  const order = await page();
  await order('cart-1', 'nb');
  await order('cart-2', 'en');
  expect(languages()).toEqual(['nb', 'en']);
});

it.each([['the same page'], ['a reload']])(
  'keeps the language of one cart while another is ordered: %s',
  async (after) => {
    let order = await page();
    await order('oslo', 'nb');
    await order('bergen', 'ar');
    if (after === 'a reload') order = await page();
    await order('oslo', 'en');
    await order('bergen', 'en');
    expect(languages()).toEqual(['nb', 'ar', 'nb', 'ar']);
  }
);

it('remembers the last ten carts', async () => {
  const order = await page();
  for (let i = 1; i <= 11; i++) await order(`cart-${i}`, 'nb');
  await order('cart-2', 'en');
  await order('cart-1', 'en');
  expect(languages().slice(11)).toEqual(['nb', 'en']);
});

it('sends no language for a cart an older version of the package already sent', async () => {
  const order = await page();
  const { createDraftStore } = await import('../../src/core/draft-store');
  const store = createDraftStore({ site: 'demo', locationId: 'oslo' });
  store.addLine({ itemId: 'water', quantity: 1, selections: {} });
  // First try, by the version that remembered no language.
  const { idempotencyKey } = store.markSubmitted();
  // The retry, after the site was updated.
  store.markSubmitted();
  await order(idempotencyKey, 'nb');
  expect(languages()).toEqual([undefined]);
});

it('keeps the language of a retry the draft store marks again', async () => {
  const order = await page();
  const { createDraftStore } = await import('../../src/core/draft-store');
  const store = createDraftStore({ site: 'demo', locationId: 'oslo' });
  store.addLine({ itemId: 'water', quantity: 1, selections: {} });
  await order(store.markSubmitted().idempotencyKey, 'nb');
  await order(store.markSubmitted().idempotencyKey, 'en');
  expect(languages()).toEqual(['nb', 'nb']);
});

it('keeps a first try without a language without one', async () => {
  const order = await page();
  await order('cart-1');
  await order('cart-1', 'en');
  expect(languages()).toEqual([undefined, undefined]);
});

it('remembers it on the page when storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const order = await page();
  await order('cart-1', 'nb');
  await order('cart-1', 'en');
  expect(languages()).toEqual(['nb', 'nb']);
});

it('remembers it on the page when storage is full and still holds an earlier order', async () => {
  const order = await page();
  await order('cart-1', 'nb');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  await order('cart-2', 'nb');
  await order('cart-2', 'en');
  expect(languages()).toEqual(['nb', 'nb', 'nb']);
});

it.each(['not json', '7', 'null', '"text"', '[]', '[null, 7]', '{"key":"cart-1"}'])(
  'ignores a stored value that is %s',
  async (value) => {
    window.localStorage.setItem('medal-ordering:sent-language', value);
    await (await page())('cart-1', 'en');
    expect(languages()).toEqual(['en']);
  }
);
