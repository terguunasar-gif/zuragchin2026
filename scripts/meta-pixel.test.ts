import assert from 'node:assert/strict';
import {
  META_PIXEL_ID_FALLBACK,
  injectMetaPixel,
  metaPixelHeadSnippet,
  resolveMetaPixelId,
  spaPageViewAction,
} from '../src/lib/metaPixel.ts';

assert.equal(resolveMetaPixelId(undefined), META_PIXEL_ID_FALLBACK);
assert.equal(resolveMetaPixelId(''), META_PIXEL_ID_FALLBACK);
assert.equal(resolveMetaPixelId(' 1234567890 '), '1234567890');
assert.equal(resolveMetaPixelId('not-an-id'), META_PIXEL_ID_FALLBACK);
assert.equal(resolveMetaPixelId('<script>'), META_PIXEL_ID_FALLBACK);
assert.equal(resolveMetaPixelId('1234567890'), '1234567890');

const snippet = metaPixelHeadSnippet('2037726273559017');
assert.equal(snippet.split('2037726273559017').length - 1, 2);
assert.match(snippet, /fbq\('init', '2037726273559017'\)/);
assert.match(snippet, /fbq\('track', 'PageView'\)/);
assert.match(snippet, /https:\/\/connect\.facebook\.net\/en_US\/fbevents\.js/);
assert.match(snippet, /fbq\.disablePushState = true/);
assert.match(snippet, /fbq\.allowDuplicatePageViews = true/);
assert.ok(snippet.indexOf('fbq.disablePushState = true') < snippet.indexOf("fbq('init'"));
assert.match(snippet, /src="https:\/\/www\.facebook\.com\/tr\?id=2037726273559017&ev=PageView&noscript=1"/);
assert.equal(metaPixelHeadSnippet('"><img').includes('"><img'), false);
assert.match(metaPixelHeadSnippet('"><img'), /fbq\('init', '2037726273559017'\)/);

const html = '<html><head><title>x</title></head><body></body></html>';
const injected = injectMetaPixel(html, META_PIXEL_ID_FALLBACK);
assert.equal(injected.split("fbq('init'").length - 1, 1);
assert.ok(injected.indexOf("fbq('init'") < injected.indexOf('</head>'));
assert.equal(injectMetaPixel(injected, '1234567890'), injected);

assert.deepEqual(spaPageViewAction(null, '/'), { key: '/', track: false });
assert.deepEqual(spaPageViewAction('/', '/'), { key: '/', track: false });
assert.deepEqual(spaPageViewAction('/', '/wizard'), { key: '/wizard', track: true });
assert.deepEqual(spaPageViewAction('/wizard', '/wizard?step=2'), { key: '/wizard?step=2', track: true });
assert.deepEqual(spaPageViewAction('/auth/login', '/auth/login'), { key: '/auth/login', track: false });

console.log('meta pixel ok');
