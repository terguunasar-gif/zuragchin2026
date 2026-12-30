import { renderGiftCard } from './gift-art.js';

export default async function handler(_req, res) {
  try {
    const png = await renderGiftCard({ portrait: false });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(png);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'image failed' });
  }
}
