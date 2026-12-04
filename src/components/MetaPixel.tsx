import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { metaPixelLocationKey, spaPageViewAction } from '../lib/metaPixel';

/**
 * PageView for client-side route changes. The document head snippet already
 * loads the pixel once and sends the first PageView for every route shell.
 */
export default function MetaPixel() {
  const { pathname, search } = useLocation();
  const previousKey = useRef<string | null>(null);

  useEffect(() => {
    const action = spaPageViewAction(previousKey.current, metaPixelLocationKey(pathname, search));
    previousKey.current = action.key;
    if (!action.track) return;
    const fbq = window.fbq;
    if (typeof fbq !== 'function') return;
    fbq('track', 'PageView');
  }, [pathname, search]);

  return null;
}
