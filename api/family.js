import { family, isMint } from './_lib.js';

export default async function handler(req, res) {
  const ca = String((req.query && req.query.ca) || '').trim();
  if (!isMint(ca)) { res.status(400).json({ error: 'bad_ca' }); return; }
  try {
    const data = await family(ca);
    res.setHeader('cache-control', 'public, s-maxage=30, stale-while-revalidate=180');
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('cache-control', 'no-store');
    res.status(502).json({ error: 'family_unavailable' });
  }
}
