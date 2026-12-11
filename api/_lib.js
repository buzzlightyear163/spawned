// SPAWNED data layer (runs on Vercel, responses cached at the edge).
// A "kid" is any pool whose quote token is the parent's mint (pump.fun Custom Pairs and other DEX pools).

const DS = 'https://api.dexscreener.com';
const JUP = 'https://lite-api.jup.ag/tokens/v2';
const GT = 'https://api.geckoterminal.com/api/v2/networks/solana';
const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
// pump.fun opened Custom Pairs to any pump.fun coin on 8-9 Oct 2026. Older pools priced in a coin are not kids.
const SINCE = Date.parse('2026-10-08T00:00:00Z');
const isKidAge = (ts) => !ts || ts >= SINCE;

const mem = new Map();
const cget = (k, ttl) => { const e = mem.get(k); return e && Date.now() - e.t < ttl ? e.v : undefined; };
const cset = (k, v) => { if (mem.size > 3000) mem.clear(); mem.set(k, { t: Date.now(), v }); return v; };

export async function getJSON(url, ms = 7000, retry = true) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (r.status === 429 && retry) { await new Promise((ok) => setTimeout(ok, 1200)); return getJSON(url, ms, false); }
    if (!r.ok) return { __err: r.status };
    return await r.json();
  } catch (e) {
    return { __err: String((e && e.name) || e) };
  } finally { clearTimeout(timer); }
}

export const num = (x) => (x === undefined || x === null || x === '' || Number.isNaN(Number(x)) ? null : Number(x));
const sum = (...xs) => { const v = xs.map(num).filter((x) => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const okImg = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
export const isMint = (s) => typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

// ---------- sources ----------

async function dsPairs(mint, both = true) {
  const k = 'ds:' + both + mint; const c = cget(k, 20000); if (c) return c;
  const calls = [getJSON(`${DS}/token-pairs/v1/solana/${mint}`)];
  if (both) calls.push(getJSON(`${DS}/latest/dex/tokens/${mint}`));
  const [a, b] = await Promise.all(calls);
  const m = new Map();
  for (const p of [...(Array.isArray(a) ? a : []), ...((b && Array.isArray(b.pairs)) ? b.pairs : [])]) {
    if (p && p.chainId === 'solana' && p.pairAddress) m.set(p.pairAddress, p);
  }
  return cset(k, [...m.values()]);
}

async function jupToken(mint) {
  const k = 'jup:' + mint; const c = cget(k, 60000); if (c !== undefined) return c;
  const r = await getJSON(`${JUP}/search?query=${mint}`, 5000);
  const t = Array.isArray(r) ? r.find((x) => x && x.id === mint) || null : null;
  return cset(k, t);
}

// GeckoTerminal stats (with base token image) for up to 30 pools per call.
async function gtPools(addrs) {
  const out = new Map();
  const todo = [];
  for (const a of addrs) { const c = cget('gt1:' + a, 60000); if (c) out.set(a, c); else todo.push(a); }
  for (let i = 0; i < todo.length; i += 30) {
    const chunk = todo.slice(i, i + 30);
    const r = await getJSON(`${GT}/pools/multi/${chunk.join(',')}?include=base_token`, 7000);
    if (!r || !Array.isArray(r.data)) continue;
    const toks = new Map((r.included || []).map((t) => [t.id, t.attributes || {}]));
    for (const p of r.data) {
      const a = p.attributes || {};
      const bid = p.relationships && p.relationships.base_token && p.relationships.base_token.data && p.relationships.base_token.data.id;
      out.set(a.address, cset('gt1:' + a.address, { ...a, __base: toks.get(bid) || null }));
    }
  }
  return out;
}

async function gtTokenPools(mint) {
  const k = 'gtp:' + mint; const c = cget(k, 120000); if (c) return c;
  const r = await getJSON(`${GT}/tokens/${mint}/pools?page=1`, 7000);
  const list = r && Array.isArray(r.data) ? r.data : [];
  return cset(k, list.map(gtShape));
}

function gtShape(p) {
  const rel = p.relationships || {};
  const id = (x) => (x && x.data && x.data.id ? x.data.id.replace('solana_', '') : null);
  return { pool: p.attributes.address, base: id(rel.base_token), quote: id(rel.quote_token), dex: id(rel.dex), a: p.attributes };
}

async function peakFor(pool) {
  const k = 'peak:' + pool; const c = cget(k, 180000); if (c !== undefined) return c;
  const r = await getJSON(`${GT}/pools/${pool}/ohlcv/minute?aggregate=15&limit=300&currency=usd`, 6000);
  const list = r && r.data && r.data.attributes && r.data.attributes.ohlcv_list;
  if (!Array.isArray(list) || !list.length) return cset(k, null);
  let hi = 0; for (const row of list) if (row[2] > hi) hi = row[2];
  return cset(k, hi || null);
}

// ---------- family ----------

function parentFrom(mint, pools, jt) {
  const own = pools.filter((p) => p.baseToken && p.baseToken.address === mint)
    .sort((a, b) => (num(b.liquidity && b.liquidity.usd) || 0) - (num(a.liquidity && a.liquidity.usd) || 0));
  const top = own[0];
  const vol = (k) => sum(...own.map((p) => p.volume && p.volume[k]));
  return {
    mint,
    name: (jt && jt.name) || (top && top.baseToken.name) || 'Unknown coin',
    symbol: (jt && jt.symbol) || (top && top.baseToken.symbol) || '???',
    icon: okImg(jt && jt.icon) || okImg(top && top.info && top.info.imageUrl),
    price: num(jt && jt.usdPrice) ?? num(top && top.priceUsd),
    mcap: num(jt && jt.mcap) ?? num(top && (top.marketCap ?? top.fdv)),
    vol: { h1: vol('h1'), h24: vol('h24') },
    change24: num(top && top.priceChange && top.priceChange.h24),
    url: `https://pump.fun/coin/${mint}`,
    found: !!(jt || top),
  };
}

export async function family(mint) {
  const pools = await dsPairs(mint, true);
  const kidPools = new Map();
  for (const p of pools) {
    if (!(p.quoteToken && p.quoteToken.address === mint && p.baseToken)) continue;
    if (!isKidAge(p.pairCreatedAt)) continue;
    const id = p.baseToken.address;
    if (!kidPools.has(id)) kidPools.set(id, []);
    kidPools.get(id).push(p);
  }
  // DexScreener drops quiet kids and caps at 30 pools per coin: add kids GeckoTerminal still lists.
  const gtl = await gtTokenPools(mint);
  for (const g of gtl) {
    if (g.quote !== mint || !g.base || kidPools.has(g.base) || !isKidAge(Date.parse(g.a.pool_created_at))) continue;
    const nm = (g.a.name || '').split(' / ')[0];
    kidPools.set(g.base, [{ baseToken: { address: g.base, name: nm, symbol: nm }, quoteToken: { address: mint }, pairAddress: g.pool,
      dexId: g.dex === 'pump-fun' ? 'pumpfun' : g.dex, pairCreatedAt: Date.parse(g.a.pool_created_at) || null, volume: {}, priceChange: {}, __gtOnly: true }]);
  }

  const [jt, gt] = await Promise.all([jupToken(mint), gtPools([...kidPools.values()].map((ps) => ps[0].pairAddress))]);
  const parent = parentFrom(mint, pools, jt);

  const kids = [];
  for (const [id, ps] of kidPools) {
    ps.sort((a, b) => (num(b.liquidity && b.liquidity.usd) || 0) - (num(a.liquidity && a.liquidity.usd) || 0));
    const m = ps[0];
    const g = gt.get(m.pairAddress) || null;
    const gb = g && g.__base;
    const dv = (k) => sum(...ps.map((p) => p.volume && p.volume[k]));
    const gv = (k) => num(g && g.volume_usd && g.volume_usd[k]);
    const pc = (k) => num(m.priceChange && m.priceChange[k]) ?? num(g && g.price_change_percentage && g.price_change_percentage[k]);
    const dexes = [...new Set(ps.map((p) => p.dexId))];
    const migrated = dexes.includes('pumpswap') || !!(g && g.launchpad_details && g.launchpad_details.completed);
    const onCurve = !migrated && dexes.includes('pumpfun');
    const lockedTokens = sum(...ps.map((p) => p.liquidity && p.liquidity.quote));
    const liqUsd = sum(...ps.map((p) => p.liquidity && p.liquidity.usd)) ?? num(g && g.reserve_in_usd);
    let locked = lockedTokens;
    if (locked === null && onCurve && g && num(g.reserve_in_usd) && parent.price) locked = num(g.reserve_in_usd) / parent.price;
    const created = Math.min(...ps.map((p) => p.pairCreatedAt || Infinity), (g && Date.parse(g.pool_created_at)) || Infinity);
    kids.push({
      mint: id,
      name: (gb && gb.name) || m.baseToken.name || '',
      symbol: (gb && gb.symbol) || m.baseToken.symbol || '',
      icon: okImg(m.info && m.info.imageUrl) || okImg(gb && gb.image_url),
      createdAt: created === Infinity ? null : created,
      mcap: num(m.marketCap) ?? num(g && g.market_cap_usd) ?? num(m.fdv) ?? num(g && g.fdv_usd),
      price: num(m.priceUsd) ?? num(g && g.base_token_price_usd),
      vol: { m5: dv('m5') ?? gv('m5'), h1: dv('h1') ?? gv('h1'), h6: dv('h6') ?? gv('h6'), h24: dv('h24') ?? gv('h24') },
      change: { h1: pc('h1'), h24: pc('h24') },
      liqUsd, locked,
      stage: migrated ? 'migrated' : onCurve ? 'curve' : 'pool',
      venue: migrated ? 'PumpSwap' : onCurve ? 'pump.fun curve' : ({ meteora: 'Meteora', raydium: 'Raydium', orca: 'Orca' }[dexes[0]] || dexes[0] || 'pool'),
      pool: m.pairAddress,
      url: id.endsWith('pump') ? `https://pump.fun/coin/${id}` : `https://dexscreener.com/solana/${m.pairAddress}`,
    });
  }

  // Rug check: drawdown from the 15-minute-candle high for the kids that actually traded.
  const traded = kids.filter((k) => (k.vol.h24 || 0) > 1500 && k.price).sort((a, b) => b.vol.h24 - a.vol.h24).slice(0, 3);
  const highs = await Promise.all(traded.map((k) => peakFor(k.pool)));
  traded.forEach((k, i) => { if (highs[i]) k.drawdown = Math.max(0, 1 - k.price / highs[i]); });

  const now = Date.now();
  for (const k of kids) {
    const why = [];
    if (k.drawdown !== undefined && k.drawdown >= 0.9) why.push(`${Math.round(k.drawdown * 100)}% below its top`);
    else if ((k.change.h24 ?? 0) <= -90 || (k.change.h1 ?? 0) <= -90) why.push('fell more than 90%');
    if (k.stage === 'migrated' && k.liqUsd !== null && k.liqUsd < 1500) why.push('liquidity pulled');
    const quiet = !((k.vol.h1 || 0) > 0) && !((k.vol.h6 || 0) > 25);
    k.state = why.length ? 'rugged' : quiet && (k.createdAt === null || now - k.createdAt > 30 * 60000) ? 'dead' : 'live';
    k.why = why;
    k.fresh = !!(k.createdAt && now - k.createdAt < 20 * 60000);
  }
  kids.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  const kidVol24 = sum(...kids.map((k) => k.vol.h24)) || 0;
  const lockedTotal = sum(...kids.map((k) => k.locked)) || 0;
  return {
    parent,
    kids,
    totals: {
      kids: kids.length,
      live: kids.filter((k) => k.state === 'live').length,
      rugged: kids.filter((k) => k.state === 'rugged').length,
      dead: kids.filter((k) => k.state === 'dead').length,
      migrated: kids.filter((k) => k.stage === 'migrated').length,
      born24: kids.filter((k) => k.createdAt && now - k.createdAt < 864e5).length,
      kidVol24,
      kidVol1h: sum(...kids.map((k) => k.vol.h1)) || 0,
      flow: parent.vol.h24 ? kidVol24 / parent.vol.h24 : null,
      lockedUsd: parent.price ? lockedTotal * parent.price : null,
      lastSpawn: kids.reduce((m, k) => Math.max(m, k.createdAt || 0), 0) || null,
    },
    at: now,
  };
}

// ---------- hot families + spawn feed ----------

export async function hot() {
  const c = cget('hot', 45000); if (c) return c;
  const [tr, tt, g1, g2] = await Promise.all([
    getJSON(`${JUP}/toptrending/1h?limit=50`),
    getJSON(`${JUP}/toptraded/1h?limit=50`),
    getJSON(`${GT}/dexes/pump-fun/pools?page=1&sort=h24_volume_usd_desc`),
    getJSON(`${GT}/dexes/pump-fun/pools?page=1&sort=h24_tx_count_desc`),
  ]);

  const cands = new Map(); // mint -> partial parent info
  for (const t of [...(Array.isArray(tr) ? tr : []), ...(Array.isArray(tt) ? tt : [])]) {
    if (!t || !t.id || cands.has(t.id)) continue;
    if (!(t.id.endsWith('pump') || t.launchpad === 'pump.fun')) continue;
    cands.set(t.id, { name: t.name, symbol: t.symbol, icon: okImg(t.icon), mcap: num(t.mcap) });
  }
  // Kids GeckoTerminal sees trading on the curve point straight at their parents.
  const gtKids = [];
  for (const r of [g1, g2]) for (const p of (r && Array.isArray(r.data) ? r.data : [])) {
    const g = gtShape(p);
    if (!g.quote || g.quote === SOL || g.quote === USDC || !g.quote.endsWith('pump')) continue;
    gtKids.push(g);
    if (!cands.has(g.quote)) cands.set(g.quote, {});
  }

  const list = [...cands.entries()].slice(0, 48);
  const fams = await Promise.all(list.map(async ([mint, info]) => {
    const pools = await dsPairs(mint, false);
    const kids = new Map();
    for (const p of pools) {
      if (!(p.quoteToken && p.quoteToken.address === mint && p.baseToken)) continue;
      if (!isKidAge(p.pairCreatedAt)) continue;
      const id = p.baseToken.address;
      const prev = kids.get(id);
      const v = num(p.volume && p.volume.h24) || 0;
      kids.set(id, { mint: id, symbol: p.baseToken.symbol, name: p.baseToken.name, createdAt: Math.min(p.pairCreatedAt || Infinity, prev ? prev.createdAt : Infinity), vol24: (prev ? prev.vol24 : 0) + v });
    }
    for (const g of gtKids) {
      if (g.quote !== mint || !isKidAge(Date.parse(g.a.pool_created_at))) continue;
      const v = num(g.a.volume_usd && g.a.volume_usd.h24) || 0;
      const nm = (g.a.name || '').split(' / ')[0];
      const prev = kids.get(g.base);
      if (!prev) kids.set(g.base, { mint: g.base, symbol: nm, name: nm, createdAt: Date.parse(g.a.pool_created_at) || Infinity, vol24: v });
      else if (!prev.vol24) prev.vol24 = v;
    }
    const own = pools.filter((p) => p.baseToken && p.baseToken.address === mint)
      .sort((a, b) => (num(b.liquidity && b.liquidity.usd) || 0) - (num(a.liquidity && a.liquidity.usd) || 0));
    const top = own[0];
    return {
      mint,
      name: info.name || (top && top.baseToken.name) || '',
      symbol: info.symbol || (top && top.baseToken.symbol) || '',
      icon: info.icon || okImg(top && top.info && top.info.imageUrl),
      mcap: info.mcap ?? num(top && (top.marketCap ?? top.fdv)),
      vol24: sum(...own.map((p) => p.volume && p.volume.h24)) || 0,
      kids: [...kids.values()].map((k) => ({ ...k, createdAt: k.createdAt === Infinity ? null : k.createdAt })),
    };
  }));

  const now = Date.now();
  const withKids = fams.filter((f) => f.kids.length && f.symbol);
  for (const f of withKids) {
    f.kidCount = f.kids.length;
    f.born24 = f.kids.filter((k) => k.createdAt && now - k.createdAt < 864e5).length;
    f.kidVol24 = f.kids.reduce((a, k) => a + (k.vol24 || 0), 0);
    f.newest = f.kids.reduce((m, k) => Math.max(m, k.createdAt || 0), 0) || null;
  }
  withKids.sort((a, b) => (b.born24 - a.born24) || (b.kidVol24 - a.kidVol24));

  const feed = [];
  for (const f of withKids) for (const k of f.kids) if (k.createdAt) feed.push({ ...k, parent: f.symbol, parentMint: f.mint });
  feed.sort((a, b) => b.createdAt - a.createdAt);

  const out = {
    families: withKids.slice(0, 16).map((f) => ({ ...f, kids: f.kids.sort((a, b) => (b.vol24 || 0) - (a.vol24 || 0)).slice(0, 24) })),
    feed: feed.slice(0, 40),
    totals: {
      families: withKids.length,
      born24: withKids.reduce((a, f) => a + f.born24, 0),
      kidVol24: withKids.reduce((a, f) => a + f.kidVol24, 0),
      scanned: list.length,
    },
    at: now,
  };
  return cset('hot', out);
}

export async function find(q) {
  if (isMint(q)) return [{ mint: q }];
  const r = await getJSON(`${JUP}/search?query=${encodeURIComponent(q)}`, 5000);
  const list = Array.isArray(r) ? r : [];
  return list
    .filter((t) => t && t.id && (t.id.endsWith('pump') || t.launchpad === 'pump.fun'))
    .map((t) => ({ mint: t.id, name: t.name, symbol: t.symbol, icon: okImg(t.icon), mcap: num(t.mcap),
      vol24: sum(t.stats24h && t.stats24h.buyVolume, t.stats24h && t.stats24h.sellVolume) || 0 }))
    .sort((a, b) => b.vol24 - a.vol24)
    .slice(0, 8);
}
