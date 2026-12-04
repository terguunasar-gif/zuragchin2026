/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_META_PIXEL_ID?: string;
}

type FacebookPixel = {
  (command: 'init', pixelId: string): void;
  (command: 'track', event: 'PageView'): void;
  disablePushState?: boolean;
  allowDuplicatePageViews?: boolean;
  loaded?: boolean;
  version?: string;
  queue?: unknown[];
};

interface Window {
  fbq?: FacebookPixel;
  _fbq?: FacebookPixel;
}
