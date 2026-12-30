import { renderGiftCard } from './gift-art.js';

export default async function handler(req, res) {
  const code = String(req.query?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  if (code.length < 6) {
    res.status(404).json({ error: 'not found' });
    return;
  }
  try {
    const png = await renderGiftCard({ code, portrait: true });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Content-Disposition', `inline; filename="zuragchin-gift-${code}.png"`);
    res.status(200).send(png);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'card failed' });
  }
}
