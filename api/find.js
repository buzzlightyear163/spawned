import { find } from './_lib.js';

export default async function handler(req, res) {
  const q = String((req.query && req.query.q) || '').trim().slice(0, 64);
  if (!q) { res.status(400).json({ error: 'empty' }); return; }
  try {
    const data = await find(q);
    res.setHeader('cache-control', 'public, s-maxage=120, stale-while-revalidate=600');
    res.status(200).json({ results: data });
  } catch (e) {
    res.status(502).json({ error: 'search_unavailable' });
  }
}
