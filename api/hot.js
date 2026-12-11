import { hot } from './_lib.js';

export default async function handler(req, res) {
  try {
    const data = await hot();
    res.setHeader('cache-control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('cache-control', 'no-store');
    res.status(502).json({ error: 'radar_unavailable' });
  }
}
