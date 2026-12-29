import assert from 'node:assert/strict';
import {
  KHAN_ANDROID_PACKAGE, KHAN_APP_STORE, KHAN_PLAY_STORE, KHAN_WEB,
  accountDigits, khanBankAndroidIntent, khanBankOpenPlan,
  invoiceNumberFromPayoutRpc, payoutAmountPlain, payoutIdFromRpc, payoutTransferNote, watchKhanAppOpen,
} from '../src/lib/khanBank.ts';

const intent = khanBankAndroidIntent();
assert.equal(
  intent,
  'intent://q#Intent;scheme=khanbank;package=com.khanbank.retail;S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.khanbank.retail;end',
);
assert.equal(KHAN_ANDROID_PACKAGE, 'com.khanbank.retail');
assert.equal(intent.includes('qPay_QRcode'), false);
assert.equal(intent.includes('mn.slide'), false);
assert.equal(intent.includes(encodeURIComponent(KHAN_PLAY_STORE)), true);

const android = khanBankOpenPlan({ android: true, ios: false });
assert.equal(android.kind, 'android');
assert.equal(android.href, intent);
assert.equal(android.fallbackHref, KHAN_PLAY_STORE);
assert.equal(android.newTab, false);

const ios = khanBankOpenPlan({ android: false, ios: true });
assert.equal(ios.kind, 'ios');
assert.equal(ios.href, 'khanbank://');
assert.equal(ios.fallbackHref, KHAN_APP_STORE);
assert.equal(ios.fallbackHref.includes('id1555908766'), true);
assert.equal(ios.newTab, false);

const desktop = khanBankOpenPlan({ android: false, ios: false });
assert.equal(desktop.kind, 'web');
assert.equal(desktop.href, KHAN_WEB);
assert.equal(desktop.href.startsWith('https://'), true);
assert.equal(desktop.href.includes('khanbank://'), false);
assert.equal(desktop.newTab, true);

const ipadOverAndroid = khanBankOpenPlan({ android: true, ios: true });
assert.equal(ipadOverAndroid.kind, 'android');

assert.equal(payoutAmountPlain(97920), '97920');
assert.equal(payoutAmountPlain(97920.2), '97920');
assert.equal(payoutAmountPlain('97920.00'), '97920');
assert.equal(payoutAmountPlain('₮97,920'), '97920');
assert.equal(payoutAmountPlain(''), '0');

assert.equal(accountDigits('5057337078'), '5057337078');
assert.equal(accountDigits('5057 337-078'), '5057337078');
assert.equal(accountDigits(''), '');

assert.equal(
  payoutTransferNote('a1b2c3d4-e5f6-7890-abcd-ef1234567890'),
  'Zuragchin таталт #a1b2c3d4',
);
assert.equal(payoutTransferNote(''), 'Zuragchin таталт #payout');
assert.equal(
  payoutTransferNote('a1b2c3d4-e5f6-7890-abcd-ef1234567890', 'ZRG-20261229-0001'),
  'Zuragchin ZRG-20261229-0001',
);
assert.equal(
  payoutTransferNote('a1b2c3d4-e5f6-7890-abcd-ef1234567890', '  '),
  'Zuragchin таталт #a1b2c3d4',
);
assert.equal(invoiceNumberFromPayoutRpc({ id: 'x', invoice_number: 'ZRG-20261229-0001' }), 'ZRG-20261229-0001');
assert.equal(invoiceNumberFromPayoutRpc('a1b2c3d4-e5f6-7890-abcd-ef1234567890'), '');
assert.equal(payoutIdFromRpc({ id: 'payout-1', invoice_number: 'ZRG-20261229-0001' }), 'payout-1');
assert.equal(payoutIdFromRpc('payout-1'), 'payout-1');

type Listener = () => void;
function fakeDoc(initial: 'visible' | 'hidden') {
  const listeners = new Map<string, Listener[]>();
  const doc = {
    visibilityState: initial as DocumentVisibilityState,
    addEventListener(type: string, fn: Listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.set(type, (listeners.get(type) ?? []).filter(f => f !== fn));
    },
  };
  return {
    doc,
    fire(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    },
  };
}

{
  const fake = fakeDoc('visible');
  const g = globalThis as { document?: unknown; window?: unknown };
  const prevDoc = g.document;
  const prevWin = g.window;
  g.document = fake.doc;
  g.window = {
    setTimeout,
    clearTimeout,
    addEventListener: fake.doc.addEventListener,
    removeEventListener: fake.doc.removeEventListener,
  };
  let calls = 0;
  const stop = watchKhanAppOpen(() => { calls += 1; }, 30);
  await new Promise(r => setTimeout(r, 50));
  assert.equal(calls, 1);
  stop();
  g.document = prevDoc;
  g.window = prevWin;
}

{
  const fake = fakeDoc('visible');
  const g = globalThis as { document?: unknown; window?: unknown };
  const prevDoc = g.document;
  const prevWin = g.window;
  g.document = fake.doc;
  g.window = {
    setTimeout,
    clearTimeout,
    addEventListener: fake.doc.addEventListener,
    removeEventListener: fake.doc.removeEventListener,
  };
  let calls = 0;
  watchKhanAppOpen(() => { calls += 1; }, 40);
  fake.doc.visibilityState = 'hidden';
  fake.fire('visibilitychange');
  await new Promise(r => setTimeout(r, 60));
  assert.equal(calls, 0);
  g.document = prevDoc;
  g.window = prevWin;
}

console.log('khan bank ok');
