import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const script = fs.readFileSync(new URL('../attribution.js', import.meta.url), 'utf8');

function link(href) {
  const attrs = { href };
  return {
    getAttribute(name) {
      return attrs[name] ?? null;
    },
    setAttribute(name, value) {
      attrs[name] = String(value);
    },
  };
}

function run({ search = '', stored = null, account = '/account?ref=123', storageThrows = false } = {}) {
  const accountLink = link(account);
  const helpLink = link('/help');
  const links = [accountLink, helpLink];
  const store = new Map();
  if (stored) store.set('vff_attribution_v1', JSON.stringify(stored));
  const localStorage = {
    getItem(key) {
      if (storageThrows) throw new Error('unavailable');
      return store.get(key) ?? null;
    },
    setItem(key, value) {
      if (storageThrows) throw new Error('unavailable');
      store.set(key, value);
    },
    removeItem(key) {
      if (storageThrows) throw new Error('unavailable');
      store.delete(key);
    },
  };
  const document = {
    readyState: 'complete',
    documentElement: {},
    addEventListener() {},
    querySelectorAll() {
      return links;
    },
  };
  const window = {
    location: {
      search,
      origin: 'https://vff.friends-connect.com',
      hostname: 'vff.friends-connect.com',
    },
  };
  vm.runInNewContext(script, {
    window,
    document,
    localStorage,
    URL,
    URLSearchParams,
    Date,
    JSON,
    Array,
    String,
    Object,
    RegExp,
    Error,
  });
  return { accountLink, helpLink, store };
}

test('incoming all-vpn labels are copied to /account and ref is preserved', () => {
  const { accountLink, helpLink } = run({
    search: '?utm_source=all-vpn&utm_medium=referral&utm_campaign=vff&utm_content=ratings-price&utm_term=rating',
  });
  const url = new URL(accountLink.getAttribute('href'), 'https://vff.friends-connect.com');
  assert.equal(url.pathname, '/account');
  assert.equal(url.searchParams.get('utm_source'), 'all-vpn');
  assert.equal(url.searchParams.get('utm_content'), 'ratings-price');
  assert.equal(url.searchParams.get('utm_term'), 'rating');
  assert.equal(url.searchParams.get('ref'), '123');
  assert.equal(helpLink.getAttribute('href'), '/help');
});

test('an existing first-touch set survives a later page without UTM', () => {
  const stored = {
    ts: Date.now() - 1000,
    utm_source: 'all-vpn',
    utm_medium: 'referral',
    utm_campaign: 'vff',
    utm_content: 'services-vpn-for-friends',
    utm_term: 'card',
  };
  const { accountLink } = run({ stored });
  const url = new URL(accountLink.getAttribute('href'), 'https://vff.friends-connect.com');
  assert.equal(url.searchParams.get('utm_source'), 'all-vpn');
  assert.equal(url.searchParams.get('utm_content'), 'services-vpn-for-friends');
});

test('an expired first-touch set is replaced only by a valid incoming set', () => {
  const expired = {
    ts: Date.now() - 31 * 24 * 60 * 60 * 1000,
    utm_source: 'old',
  };
  const { accountLink } = run({
    stored: expired,
    search: '?utm_source=all-vpn&utm_content=home&utm_term=hero',
  });
  const url = new URL(accountLink.getAttribute('href'), 'https://vff.friends-connect.com');
  assert.equal(url.searchParams.get('utm_source'), 'all-vpn');
  assert.equal(url.searchParams.get('utm_content'), 'home');
});

test('unavailable localStorage does not break navigation', () => {
  const { accountLink } = run({
    storageThrows: true,
    search: '?utm_source=all-vpn&utm_content=home',
  });
  const url = new URL(accountLink.getAttribute('href'), 'https://vff.friends-connect.com');
  assert.equal(url.searchParams.get('utm_source'), 'all-vpn');
  assert.equal(url.searchParams.get('ref'), '123');
});

test('no UTM means no rewrite of the original account link', () => {
  const { accountLink } = run();
  assert.equal(accountLink.getAttribute('href'), '/account?ref=123');
});
