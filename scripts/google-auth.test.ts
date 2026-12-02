import assert from 'node:assert/strict';
import {
  googleDisplayName,
  googleRedirectTo,
  oauthErrorMessage,
  safeNext,
  shouldFillProfileName,
} from '../src/lib/googleAuth.ts';

assert.equal(googleRedirectTo('https://zuragchin.mn', '/wizard'), 'https://zuragchin.mn/auth/callback?next=%2Fwizard');
assert.equal(googleRedirectTo('https://zuragchin.mn/', null), 'https://zuragchin.mn/auth/callback?next=%2Fdashboard');
assert.equal(safeNext('https://evil.test'), null);
assert.equal(safeNext('//evil.test'), null);
assert.equal(safeNext('/album/1'), '/album/1');

assert.equal(googleDisplayName({ full_name: 'Болд Дорж', name: 'Bold' }), 'Болд Дорж');
assert.equal(googleDisplayName({ name: 'Bold' }), 'Bold');
assert.equal(googleDisplayName({}), '');
assert.equal(shouldFillProfileName('', 'a@b.com'), true);
assert.equal(shouldFillProfileName('a', 'a@b.com'), true);
assert.equal(shouldFillProfileName('Болд', 'a@b.com'), false);

assert.ok(oauthErrorMessage('Provider is not enabled').includes('асаагүй'));
assert.ok(oauthErrorMessage('Unsupported provider: provider is not enabled').includes('асаагүй'));
assert.equal(oauthErrorMessage(''), 'Google-ээр нэвтэрч чадсангүй. Дахин оролдоно уу.');

console.log('google-auth.test.ts ok');
