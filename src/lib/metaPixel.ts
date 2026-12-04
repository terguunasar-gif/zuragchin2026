/** Meta Pixel dataset ID. Set VITE_META_PIXEL_ID in Vercel to override. */
export const META_PIXEL_ID_FALLBACK = '2037726273559017';

const PIXEL_ID_PATTERN = /^\d{5,20}$/;

export function resolveMetaPixelId(value: string | undefined | null): string {
  const trimmed = (value ?? '').trim();
  return PIXEL_ID_PATTERN.test(trimmed) ? trimmed : META_PIXEL_ID_FALLBACK;
}

export function metaPixelLocationKey(pathname: string, search: string): string {
  return `${pathname}${search}`;
}

/**
 * The head snippet already sends PageView for the first document.
 * A later location key is a client-side navigation and should send another one.
 * Repeating the same key (Strict Mode re-run, same URL) does not.
 */
export function spaPageViewAction(
  previousKey: string | null,
  nextKey: string,
): { key: string; track: boolean } {
  if (previousKey === nextKey) return { key: nextKey, track: false };
  return { key: nextKey, track: previousKey !== null };
}

/**
 * Official Meta Pixel base code (fbq init + PageView), plus two flags required
 * for this SPA:
 * - disablePushState: fbevents.js also sends PageView on history.pushState.
 *   React Router is the source of truth, so that listener would double-count.
 * - allowDuplicatePageViews: an explicit fbq('track','PageView') is otherwise
 *   ignored after the first one on the page.
 * The pixel id is digits-only before it is interpolated.
 */
export function metaPixelHeadSnippet(pixelId: string): string {
  const id = resolveMetaPixelId(pixelId);
  return `<!-- Meta Pixel Code -->
<script>
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq.disablePushState = true;
fbq.allowDuplicatePageViews = true;
fbq('init', '${id}');
fbq('track', 'PageView');
</script>
<noscript><img height="1" width="1" style="display:none"
src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1"
/></noscript>
<!-- End Meta Pixel Code -->`;
}

export function injectMetaPixel(html: string, pixelId: string): string {
  if (html.includes('connect.facebook.net/en_US/fbevents.js') || html.includes("fbq('init'")) return html;
  const block = metaPixelHeadSnippet(pixelId)
    .split('\n')
    .map((line) => `    ${line}`)
    .join('\n');
  return html.replace('</head>', `${block}\n  </head>`);
}
