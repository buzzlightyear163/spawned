/* SPAWNED front end. Data comes from /api/hot, /api/family and /api/find (Vercel functions). */
(() => {
  'use strict';

  // Fill in at launch: the $SPAWNED mint shows the buy button and the CA in the footer.
  const CONFIG = { ca: 'Fgt7eQ71hu9jwt9zC44QRXZp4LhahuCwRuQ9Atncmjgx' };

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isMint = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
  const safeImg = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
  const clean = (s, n = 12) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t ? (t.length > n ? t.slice(0, n - 1) + '…' : t) : '???'; };
  const sym = (s, n) => '$' + clean(s, n).replace(/^\$/, '');

  function money(n) {
    if (n === null || n === undefined || Number.isNaN(n)) return '—';
    const a = Math.abs(n);
    if (a < 1) return '$0';
    if (a < 1e3) return '$' + Math.round(n);
    if (a < 1e6) return '$' + (n / 1e3).toFixed(a < 1e4 ? 1 : 0) + 'K';
    if (a < 1e9) return '$' + (n / 1e6).toFixed(a < 1e7 ? 2 : 1) + 'M';
    return '$' + (n / 1e9).toFixed(2) + 'B';
  }
  function ago(ts) {
    if (!ts) return '—';
    const m = Math.max(0, (Date.now() - ts) / 60000);
    if (m < 1) return 'now';
    if (m < 60) return Math.floor(m) + 'm';
    if (m < 1440) return Math.floor(m / 60) + 'h';
    return Math.floor(m / 1440) + 'd';
  }
  const ageText = (ts) => { const a = ago(ts); return a === 'now' || a === '—' ? a : a + ' ago'; };
  function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  const hue = (s) => [205, 265, 320, 28, 48, 170, 190, 290][hash(s) % 8];
  function avatar(icon, label, seed, cls = '') {
    const txt = esc(clean(label, 3).replace(/^\$/, '').slice(0, 2).toUpperCase());
    const bg = `hsl(${hue(seed)} 55% 68%)`;
    const img = safeImg(icon);
    return `<span class="av ${cls}" style="background:${bg}" data-mono="${txt}">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : txt}</span>`;
  }
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && t.parentElement && t.parentElement.classList.contains('av')) { const p = t.parentElement; p.textContent = p.dataset.mono || ''; }
    if (t && t.tagName === 'image') t.remove();
  }, true);

  async function api(path, ms = 15000) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(path, { signal: ctl.signal });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw Object.assign(new Error((j && j.error) || 'http_' + r.status), { status: r.status });
      return j;
    } finally { clearTimeout(timer); }
  }

  const state = { hot: null, fam: null, sel: null, cache: new Map(), auto: true, autoIdx: 0, showAll: false, tipKid: null };

  /* ---------------- radar ---------------- */
  const C = 500, PR = 66, RMIN = 150, RMAX = 452, AMAX = 2880;
  const ageFrac = (min) => Math.min(1, Math.log1p(Math.max(0, min)) / Math.log1p(AMAX));
  const radiusFor = (ts) => RMIN + (RMAX - RMIN) * ageFrac(ts ? (Date.now() - ts) / 60000 : AMAX);

  function layout(fam) {
    let kids = fam.kids.slice();
    const MAX = 72;
    if (kids.length > MAX) {
      kids = kids.slice().sort((a, b) => (b.vol.h24 || 0) - (a.vol.h24 || 0) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, MAX);
      kids.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    }
    const n = kids.length;
    const maxV = Math.max(1, ...kids.map((k) => k.vol.h24 || 0));
    return kids.map((k, i) => {
      const a = -Math.PI / 2 + ((i + 0.5) / Math.max(n, 1)) * Math.PI * 2 + (n === 1 ? Math.PI / 5 : 0);
      const jit = ((hash(k.mint) % 21) - 10) * 0.9;
      const r = Math.max(RMIN - 4, Math.min(RMAX + 6, radiusFor(k.createdAt) + jit));
      const s = Math.sqrt((k.vol.h24 || 0) / maxV);
      const size = k.state === 'dead' ? 5.5 : k.state === 'rugged' ? 7 + 13 * s : 7.5 + 19 * s;
      return { k, i, a, r, s, size, x: C + Math.cos(a) * r, y: C + Math.sin(a) * r };
    });
  }

  function renderRadar(fam, animate) {
    const svg = $('#radarSvg');
    const p = fam.parent;
    const nodes = layout(fam);
    let out = `<defs>
      <radialGradient id="pglow"><stop offset="0" stop-color="#CBFF4D" stop-opacity=".22"/><stop offset=".55" stop-color="#CBFF4D" stop-opacity=".05"/><stop offset="1" stop-color="#CBFF4D" stop-opacity="0"/></radialGradient>
      <clipPath id="pclip"><circle cx="${C}" cy="${C}" r="${PR - 5}"/></clipPath></defs>`;

    // growth rings: distance from the parent is age
    for (const [lbl, min] of [['10M', 10], ['1H', 60], ['6H', 360], ['2D', 2880]]) {
      const r = RMIN + (RMAX - RMIN) * ageFrac(min);
      out += `<circle class="ring" cx="${C}" cy="${C}" r="${r.toFixed(1)}"/>`;
      out += `<text class="ring-lbl" x="${C}" y="${(C + r + 18).toFixed(1)}" text-anchor="middle">${lbl}</text>`;
    }
    out += `<circle class="p-glow" cx="${C}" cy="${C}" r="230"/>`;

    // branches
    const order = { dead: 0, rugged: 1, live: 2 };
    const byLayer = nodes.slice().sort((a, b) => order[a.k.state] - order[b.k.state] || a.s - b.s);
    out += '<g class="branches">';
    for (const nd of byLayer) {
      const sx = C + Math.cos(nd.a) * (PR + 4), sy = C + Math.sin(nd.a) * (PR + 4);
      const ca = nd.a - 0.42, cr = nd.r * 0.6;
      const cx = C + Math.cos(ca) * cr, cy = C + Math.sin(ca) * cr;
      const len = Math.hypot(nd.x - sx, nd.y - sy) * 1.12 + 10;
      const cls = nd.k.stage === 'migrated' && nd.k.state === 'live' ? 'b-mig' : 'b-' + nd.k.state;
      const w = nd.k.state === 'dead' ? 1 : nd.k.state === 'rugged' ? 1 + 3 * nd.s : 1.3 + 4.6 * nd.s;
      out += `<path class="branch ${cls}" style="--l:${len.toFixed(0)};--i:${nd.i}" stroke-width="${w.toFixed(2)}" d="M${sx.toFixed(1)} ${sy.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${nd.x.toFixed(1)} ${nd.y.toFixed(1)}"/>`;
    }
    out += '</g>';

    // parent
    const mono = esc(clean(p.symbol, 4).replace(/^\$/, '').slice(0, 3).toUpperCase());
    const pimg = safeImg(p.icon);
    out += `<circle class="p-pulse" cx="${C}" cy="${C}" r="${PR}"/><circle class="p-pulse" cx="${C}" cy="${C}" r="${PR}" style="animation-delay:1.6s"/>`;
    out += `<circle class="p-ring" cx="${C}" cy="${C}" r="${PR}"/>`;
    out += `<text class="p-mono" x="${C}" y="${C + 12}" text-anchor="middle">${mono}</text>`;
    if (pimg) out += `<image href="${esc(pimg)}" x="${C - PR + 5}" y="${C - PR + 5}" width="${(PR - 5) * 2}" height="${(PR - 5) * 2}" clip-path="url(#pclip)" preserveAspectRatio="xMidYMid slice"/>`;

    // kids
    const labelled = new Set(nodes.filter((n) => (n.k.vol.h24 || 0) > 0 && n.k.state !== 'dead').sort((a, b) => (b.k.vol.h24 || 0) - (a.k.vol.h24 || 0)).slice(0, 8).map((n) => n.k.mint));
    nodes.filter((n) => n.k.fresh).slice(-3).forEach((n) => labelled.add(n.k.mint));
    if (labelled.size < 4) nodes.slice(-4).forEach((n) => labelled.add(n.k.mint));
    // place labels biggest-first and drop any that would overlap one already placed
    const mob = matchMedia('(max-width: 900px)').matches, fs = mob ? 27 : 17;
    // on desktop the flow number (top-left) and spawn count (top-right) sit over the radar: keep labels clear of them
    const placed = mob ? [] : [[0, 0, 470, 130], [720, 0, 1000, 110]], labels = new Map();
    for (const nd of nodes.filter((n) => labelled.has(n.k.mint)).sort((a, b) => (b.k.vol.h24 || 0) - (a.k.vol.h24 || 0))) {
      const txt = sym(nd.k.symbol, 10), tw = txt.length * fs * 0.62;
      const ux = Math.cos(nd.a), uy = Math.sin(nd.a), off = nd.size + 10;
      let anchor = ux > 0.3 ? 'start' : ux < -0.3 ? 'end' : 'middle';
      let lx = nd.x + ux * off;
      const ly = nd.y + uy * off + (anchor === 'middle' ? (uy > 0 ? fs * 0.9 : -4) : fs * 0.35);
      if (anchor === 'end' && lx - tw < 4) { anchor = 'start'; lx = nd.x + nd.size + 8; }
      else if (anchor === 'start' && lx + tw > 996) { anchor = 'end'; lx = nd.x - nd.size - 8; }
      else if (anchor === 'middle') lx = Math.min(996 - tw / 2, Math.max(4 + tw / 2, lx));
      const x0 = anchor === 'start' ? lx : anchor === 'end' ? lx - tw : lx - tw / 2;
      const box = [x0 - 4, ly - fs, x0 + tw + 4, ly + 5];
      if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      placed.push(box);
      labels.set(nd.k.mint, { txt, lx, ly, anchor });
    }
    out += '<g class="kids-g">';
    for (const nd of nodes) {
      const k = nd.k;
      const x = nd.x.toFixed(1), y = nd.y.toFixed(1), r = nd.size.toFixed(1);
      out += `<g class="kid" data-mint="${esc(k.mint)}" style="--i:${nd.i}" tabindex="0"><g class="kid-body">`;
      if (k.state === 'live') out += `<circle class="halo" cx="${x}" cy="${y}" r="${(nd.size * 2.1).toFixed(1)}"/>`;
      out += `<circle class="dot-${k.state}" cx="${x}" cy="${y}" r="${r}"/>`;
      if (k.stage === 'migrated') out += `<circle class="mig" cx="${x}" cy="${y}" r="${(nd.size + 5).toFixed(1)}"/>`;
      if (k.fresh && k.state !== 'rugged') out += `<circle class="fresh" cx="${x}" cy="${y}" r="${(nd.size + 3).toFixed(1)}"/>`;
      out += `<circle cx="${x}" cy="${y}" r="${Math.max(16, nd.size + 6).toFixed(1)}" fill="transparent"/>`;
      out += '</g>';
      const lb = labels.get(k.mint);
      if (lb) out += `<text class="kid-lbl${k.state === 'live' ? '' : ' dim'}" x="${lb.lx.toFixed(1)}" y="${lb.ly.toFixed(1)}" text-anchor="${lb.anchor}">${esc(lb.txt)}</text>`;
      out += '</g>';
    }
    out += '</g>';

    svg.innerHTML = out;
    svg.classList.toggle('grow', !!animate);
    state.nodes = new Map(nodes.map((n) => [n.k.mint, n]));

    // overlays
    const t = fam.totals;
    const ps = sym(p.symbol, 10);
    let flow = '';
    if (t.flow !== null && t.flow !== undefined && t.kidVol24 > 0) flow = t.flow >= 1 ? ` · ${t.flow.toFixed(1)}x ${esc(ps)}'s own volume` : ` · ${Math.max(1, Math.round(t.flow * 100))}% of ${esc(ps)}'s own volume`;
    $('#radarFlow').innerHTML = `<span class="big">${money(t.kidVol24)}</span><span class="small">spawn volume through ${esc(ps)} · 24h${flow}</span>`;
    $('#radarCount').innerHTML = `<b>${t.kids}</b> spawns of <b>${esc(ps)}</b><br><b>${t.live}</b> live · <b>${t.rugged}</b> rugged · <b>${t.dead}</b> dead<br>last spawn ${esc(ageText(t.lastSpawn))}`;
    const empty = $('#radarEmpty');
    if (!fam.kids.length) {
      empty.hidden = false;
      empty.innerHTML = p.found === false ? 'Could not find that coin on pump.fun.' : `No spawns on ${esc(ps)} yet. Launch a coin on pump.fun with ${esc(ps)} as the pair and it shows up here.`;
    } else empty.hidden = true;
    hideTip();
  }

  /* ---------------- tooltip ---------------- */
  function showTip(mint) {
    const nd = state.nodes && state.nodes.get(mint);
    if (!nd) return;
    const k = nd.k, tip = $('#tip');
    state.tipKid = mint;
    document.querySelectorAll('.kid.on').forEach((g) => g.classList.remove('on'));
    const g = document.querySelector(`.kid[data-mint="${CSS.escape(mint)}"]`); if (g) g.classList.add('on');
    const st = k.state === 'live' ? (k.stage === 'migrated' ? 'mig' : 'live') : k.state;
    const stTxt = k.state === 'live' ? (k.stage === 'migrated' ? 'Migrated' : 'Live') : k.state === 'rugged' ? 'Rugged' : 'Dead';
    tip.innerHTML = `<div class="tip-head">${avatar(k.icon, k.symbol, k.mint)}<div style="min-width:0"><div class="tip-name">${esc(sym(k.symbol, 14))}</div><div class="tip-sub">${esc(clean(k.name, 22))} · ${esc(k.venue)}</div></div></div>
      <div class="tip-grid"><div><span>Mcap</span>${money(k.mcap)}</div><div><span>Vol 24h</span>${money(k.vol.h24)}</div><div><span>Age</span>${esc(ago(k.createdAt))}</div><div><span>State</span><em class="chip ${st}" style="font-style:normal;height:20px">${stTxt}</em></div></div>
      ${k.why && k.why.length ? `<p class="tip-why">${esc(k.why.join(' · '))}</p>` : ''}
      <a href="${esc(k.url)}" target="_blank" rel="noopener">Open ${esc(sym(k.symbol, 10))} ↗</a>`;
    tip.hidden = false;
    const below = nd.y < 300;
    tip.style.left = Math.min(88, Math.max(12, nd.x / 10)) + '%';
    tip.style.top = ((below ? nd.y + nd.size : nd.y - nd.size) / 10) + '%';
    tip.style.transform = below ? 'translate(-50%, 16px)' : 'translate(-50%, calc(-100% - 16px))';
  }
  function hideTip() { const tip = $('#tip'); if (tip) tip.hidden = true; state.tipKid = null; document.querySelectorAll('.kid.on').forEach((g) => g.classList.remove('on')); }

  const radarEl = $('#radar');
  radarEl.addEventListener('click', (e) => {
    stopAuto();
    const g = e.target.closest('.kid');
    if (g) { e.stopPropagation(); if (state.tipKid === g.dataset.mint) hideTip(); else showTip(g.dataset.mint); return; }
    if (!e.target.closest('.tip')) hideTip();
  });
  radarEl.addEventListener('mouseover', (e) => { const g = e.target.closest('.kid'); if (g && matchMedia('(hover: hover)').matches) { stopAuto(); showTip(g.dataset.mint); } });
  radarEl.addEventListener('keydown', (e) => { const g = e.target.closest('.kid'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showTip(g.dataset.mint); } });

  /* ---------------- hot: pills, stats, ticker, families ---------------- */
  function renderHot() {
    const h = state.hot;
    if (!h) return;
    const ds = $('#heroStats');
    ds.querySelector('[data-k="families"]').textContent = h.totals.families;
    ds.querySelector('[data-k="born24"]').textContent = h.totals.born24;
    ds.querySelector('[data-k="kidVol24"]').textContent = money(h.totals.kidVol24);
    renderPills();

    const items = h.feed.slice(0, 30).map((f) => `<a href="?ca=${esc(f.parentMint)}" data-mint="${esc(f.parentMint)}"><b>${esc(sym(f.symbol, 12))}</b> spawned on <span class="on">${esc(sym(f.parent, 10))}</span> · ${esc(ago(f.createdAt))}</a>`).join('');
    const run = $('#tickerRun');
    run.innerHTML = items ? items + items : '<span>Listening for new spawns…</span>';
    run.style.setProperty('--dur', Math.max(40, h.feed.slice(0, 30).length * 5) + 's');

    $('#famGrid').innerHTML = h.families.map((f, i) => {
      const seeds = (f.kids || []).slice(0, 24).map((k) => `<i class="${(k.vol24 || 0) > 0 ? '' : 'q'}"></i>`).join('');
      return `<button class="fam-card" data-mint="${esc(f.mint)}" type="button">
        <span class="fc-rank">#${i + 1}</span>
        <div class="fc-head">${avatar(f.icon, f.symbol, f.mint)}<div><b>${esc(sym(f.symbol, 11))}</b><span>${esc(clean(f.name, 26))} · ${money(f.mcap)}</span></div></div>
        <div class="fc-seeds">${seeds}</div>
        <div class="fc-stats"><div><span>Spawns</span>${f.kidCount}</div><div><span>Born 24h</span>${f.born24}</div><div><span>Spawn vol</span>${money(f.kidVol24)}</div></div>
        <div class="kc-foot"><span>newest spawn ${esc(ageText(f.newest))}</span><span>Trace →</span></div>
      </button>`;
    }).join('') || '<p class="sec-sub">No hosts on the radar right now.</p>';
  }

  function renderPills() {
    const h = state.hot;
    const fams = h ? h.families.slice(0, 6) : [];
    const list = fams.map((f) => ({ mint: f.mint, symbol: f.symbol, icon: f.icon, kids: state.fam && state.fam.parent.mint === f.mint ? state.fam.totals.kids : f.kidCount }));
    if (state.fam && !list.some((f) => f.mint === state.fam.parent.mint)) {
      const p = state.fam.parent; list.unshift({ mint: p.mint, symbol: p.symbol, icon: p.icon, kids: state.fam.totals.kids });
    }
    $('#pills').innerHTML = list.map((f) => `<button class="pill" role="tab" type="button" data-mint="${esc(f.mint)}" aria-selected="${f.mint === state.sel}">${avatar(f.icon, f.symbol, f.mint)}${esc(sym(f.symbol, 10))}<b>${f.kids}</b></button>`).join('');
  }

  /* ---------------- family section ---------------- */
  function renderFamily(fam) {
    const p = fam.parent, t = fam.totals, ps = sym(p.symbol, 10);
    $('#famId').innerHTML = `${avatar(p.icon, p.symbol, p.mint)}<div style="min-width:0"><h2>Spawns of <em>${esc(ps)}</em></h2><p>${esc(clean(p.name, 28))} · mcap ${money(p.mcap)} · own volume 24h ${money(p.vol.h24)}</p></div>`;
    $('#famActions').innerHTML = `<button class="btn" type="button" id="copyLink">Copy link</button><a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener">pump.fun ↗</a><a class="btn" href="https://dexscreener.com/solana/${esc(p.mint)}" target="_blank" rel="noopener">DexScreener ↗</a>`;
    const flow = t.flow === null || t.flow === undefined ? '—' : t.flow >= 1 ? t.flow.toFixed(1) + 'x' : Math.round(t.flow * 100) + '%';
    const m = [['Spawns', t.kids, ''], ['Live', t.live, 'lime'], ['Rugged', t.rugged, 'red'], ['Dead', t.dead, 'red'], ['Migrated', t.migrated, 'gold'],
      ['Born 24h', t.born24, ''], ['Spawn volume 24h', money(t.kidVol24), 'lime'], ['Vs host volume', flow, ''], ['Last spawn', ageText(t.lastSpawn), '']];
    $('#metrics').innerHTML = m.map(([l, v, c]) => `<div class="metric"><span>${l}</span><b class="${c}">${esc(v)}</b></div>`).join('');

    const rank = { live: 0, rugged: 1, dead: 2 };
    const kids = fam.kids.slice().sort((a, b) => rank[a.state] - rank[b.state] || (b.vol.h24 || 0) - (a.vol.h24 || 0) || (b.createdAt || 0) - (a.createdAt || 0));
    const shown = state.showAll ? kids : kids.slice(0, 24);
    $('#kids').innerHTML = shown.map((k) => {
      const st = k.state === 'live' ? (k.stage === 'migrated' ? 'mig' : 'live') : k.state;
      const stTxt = k.state === 'live' ? (k.stage === 'migrated' ? 'Migrated' : k.fresh ? 'Newborn' : 'Live') : k.state === 'rugged' ? 'Rugged' : 'Dead';
      return `<article class="kid-card ${esc(k.state)}">
        <div class="kc-head">${avatar(k.icon, k.symbol, k.mint)}<div class="kc-name"><b>${esc(sym(k.symbol, 14))}</b><span>${esc(clean(k.name, 26))}</span></div><span class="chip ${st}">${stTxt}</span></div>
        <div class="kc-stats"><div><span>Mcap</span>${money(k.mcap)}</div><div><span>Vol 24h</span>${money(k.vol.h24)}</div><div><span>Age</span>${esc(ago(k.createdAt))}</div></div>
        <div class="kc-foot"><span class="${k.why && k.why.length ? 'why' : ''}">${esc(k.why && k.why.length ? k.why[0] : k.venue)}</span><a href="${esc(k.url)}" target="_blank" rel="noopener">Open ↗</a></div>
      </article>`;
    }).join('') + (kids.length > 24 && !state.showAll ? `<button class="btn more" type="button" id="showAll">Show all ${kids.length} spawns</button>` : '')
      || `<p class="sec-sub">No spawns yet. The first coin launched with ${esc(ps)} as its pair will show up here.</p>`;
  }

  /* ---------------- loading ---------------- */
  async function getFamily(mint) {
    const c = state.cache.get(mint);
    if (c && Date.now() - c.t < 25000) return c.v;
    const v = await api('/api/family?ca=' + encodeURIComponent(mint));
    state.cache.set(mint, { t: Date.now(), v });
    return v;
  }

  async function loadFamily(mint, { animate = true, push = false, quiet = false } = {}) {
    state.sel = mint;
    renderPills();
    if (!quiet) { radarEl.classList.add('loading'); }
    try {
      const fam = await getFamily(mint);
      if (state.sel !== mint) return;
      state.fam = fam;
      state.showAll = false;
      renderRadar(fam, animate);
      renderFamily(fam);
      renderPills();
      if (push) history.replaceState(null, '', '?ca=' + mint);
      return fam;
    } catch (e) {
      if (!quiet) msg('Could not load that coin right now. Try again in a few seconds.', true);
      throw e;
    } finally { radarEl.classList.remove('loading'); }
  }

  function msg(text, err) { const el = $('#lookupMsg'); el.textContent = text || ''; el.classList.toggle('err', !!err); }

  async function loadHot() {
    try { state.hot = await api('/api/hot', 25000); renderHot(); } catch (e) { if (!state.hot) $('#tickerRun').innerHTML = '<span>Radar is reconnecting…</span>'; }
  }

  /* ---------------- interactions ---------------- */
  function stopAuto() { state.auto = false; }

  $('#lookup').addEventListener('submit', async (e) => {
    e.preventDefault();
    stopAuto();
    const v = $('#lookupInput').value.trim().replace(/^https?:\/\/\S*\//, '');
    if (!v) { msg('Paste a coin CA or a ticker.', true); return; }
    msg('Tracing spawns…');
    try {
      let mint = v;
      if (!isMint(v)) {
        const r = await api('/api/find?q=' + encodeURIComponent(v.replace(/^\$/, '')));
        if (!r.results || !r.results.length) { msg('No pump.fun coin found for that ticker. Try the CA.', true); return; }
        mint = r.results[0].mint;
      }
      const fam = await loadFamily(mint, { push: true });
      msg(fam ? `${fam.totals.kids} spawns found for ${sym(fam.parent.symbol, 12)}.` : '');
    } catch (err) { msg(err && err.status === 400 ? 'That does not look like a Solana CA.' : 'Could not load that coin right now.', true); }
  });

  document.addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (pill) { stopAuto(); loadFamily(pill.dataset.mint, { push: true }).catch(() => {}); return; }
    const card = e.target.closest('.fam-card');
    if (card) { stopAuto(); loadFamily(card.dataset.mint, { push: true }).catch(() => {}); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const tk = e.target.closest('.ticker-run a');
    if (tk) { e.preventDefault(); stopAuto(); loadFamily(tk.dataset.mint, { push: true }).catch(() => {}); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (e.target.id === 'showAll') { state.showAll = true; renderFamily(state.fam); return; }
    if (e.target.id === 'copyLink') {
      const url = location.origin + '/?ca=' + (state.fam ? state.fam.parent.mint : '');
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => { e.target.textContent = 'Link copied'; }, () => { e.target.textContent = url; });
      setTimeout(() => { const b = $('#copyLink'); if (b) b.textContent = 'Copy link'; }, 2200);
    }
    if (e.target.closest('#footCa') && CONFIG.ca && navigator.clipboard) navigator.clipboard.writeText(CONFIG.ca).then(() => { $('#footCa').textContent = 'CA copied'; });
  });
  matchMedia('(max-width: 900px)').addEventListener('change', () => { if (state.fam) renderRadar(state.fam, false); });
  ['pointerdown', 'wheel', 'keydown'].forEach((ev) => $('.stage').addEventListener(ev, stopAuto, { passive: true }));

  /* ---------------- boot ---------------- */
  if (CONFIG.ca) {
    const b = $('#buyBtn'); b.hidden = false; b.href = 'https://pump.fun/coin/' + CONFIG.ca;
    const f = $('#footCa'); f.hidden = false; f.textContent = 'CA ' + CONFIG.ca.slice(0, 6) + '…' + CONFIG.ca.slice(-6) + ' · copy';
  }

  async function boot() {
    const qs = new URLSearchParams(location.search).get('ca');
    const fromLink = qs && isMint(qs);
    if (fromLink) { state.auto = false; loadFamily(qs).catch(() => {}); }
    await loadHot();
    if (!fromLink && state.hot && state.hot.families.length) {
      await loadFamily(state.hot.families[0].mint).catch(() => {});
    } else if (!fromLink) {
      $('#radarEmpty').hidden = false; $('#radarEmpty').textContent = 'Radar is warming up. Paste a CA above to trace its spawns.';
    }
    setInterval(() => { if (!document.hidden) loadHot(); }, 60000);
    setInterval(() => { if (!document.hidden && state.sel) { state.cache.delete(state.sel); loadFamily(state.sel, { animate: false, quiet: true }).catch(() => {}); } }, 30000);
    setInterval(() => {
      if (!state.auto || document.hidden || !state.hot || state.hot.families.length < 2) return;
      state.autoIdx = (state.autoIdx + 1) % Math.min(3, state.hot.families.length);
      loadFamily(state.hot.families[state.autoIdx].mint).catch(() => {});
    }, 11000);
  }
  boot();
})();
