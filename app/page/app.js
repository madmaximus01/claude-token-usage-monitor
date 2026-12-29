// The pages. All it knows comes from reader.js: chats (a list), use (one record per chat, day and model:
// [chat, day, model, input, write, read, output, requests, dollars, tokens without a price]) and 5-hour blocks.
'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const COLORS = ['#6c8cff', '#2dd4a7', '#ffb454', '#c084fc', '#f472b6', '#22d3ee', '#a3e635', '#fb7185', '#94a3b8'];
const BLOCK = 5 * 3600;
const ICON = {
  Overview: '<rect x="2" y="2" width="6" height="8" rx="1.5"/><rect x="11" y="2" width="5" height="4" rx="1.5"/><rect x="11" y="9" width="5" height="7" rx="1.5"/><rect x="2" y="13" width="6" height="3" rx="1.2"/>',
  Projects: '<path d="M2 5.5A1.5 1.5 0 0 1 3.500 4H7l1.500 2h6A1.500 1.500 0 0 1 16 7.500V13a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 2 13z"/>',
  Days: '<rect x="2.500" y="3.500" width="13" height="12" rx="2"/><path d="M2.500 7.500h13M6 2v3M12 2v3"/>',
  Models: '<path d="M9 2l6 3.500v7L9 16l-6-3.500v-7zM3 5.500l6 3.500 6-3.500M9 9v7"/>',
  '5-hour blocks': '<circle cx="9" cy="9" r="7"/><path d="M9 5v4l3 2"/>',
  Sessions: '<path d="M3 4.500A1.500 1.500 0 0 1 4.500 3h9A1.500 1.500 0 0 1 15 4.500v6a1.500 1.500 0 0 1-1.500 1.500H8l-3.500 3v-3A1.500 1.500 0 0 1 3 10.500z"/>',
};
const kept = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const S = { data: null, at: 0, page: 'Overview', metric: kept('metric', 'tokens'), range: kept('range', { Overview: 30 }), sort: {}, find: '', project: null, day: null, open: null, show: 200, load: null, error: '', none: false, prices: null, busy: false };

// ---- numbers and days in plain words
const int = (v) => Math.round(v).toLocaleString('en-US');
const short = (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}K` : String(Math.round(v)));
const usd = (v) => `$${v >= 1000 ? int(v) : v.toFixed(2)}`;
const usdShort = (v) => (v >= 10000 ? `$${(v / 1000).toFixed(1)}K` : v >= 100 ? `$${int(v)}` : `$${v.toFixed(2)}`);
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const asDay = (k) => new Date(`${k}T12:00`);
const dayName = (k, o = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) => asDay(k).toLocaleDateString('en-AU', o);
const dayShort = (k) => dayName(k, { day: 'numeric', month: 'short' });
const clock = (t) => new Date(t * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const when = (t) => `${dayName(dayKey(new Date(t * 1000)), { day: 'numeric', month: 'short', year: 'numeric' })}, ${clock(t)}`;
const daysBack = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return dayKey(d); };
const modelName = (id) => {
  let m = /claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id), n = m && m[1], v = m && m.slice(2);
  if (!m && (m = /claude-(\d{1,2})(?:-(\d{1,2}))?-([a-z]+)/.exec(id))) { n = m[3]; v = m.slice(1, 3); }
  return n ? `${n[0].toUpperCase()}${n.slice(1)} ${v.filter((x) => x && +x).map(Number).join('.')}` : id.replace(/^claude-/, '');
};

// ---- adding up
const zero = () => ({ i: 0, w: 0, r: 0, o: 0, n: 0, c: 0, u: 0 });
const put = (t, u) => { t.i += u[3]; t.w += u[4]; t.r += u[5]; t.o += u[6]; t.n += u[7]; t.c += u[8]; t.u += u[9]; return t; };
const fresh = (t) => t.i + t.w + t.o;                                     // new tokens: all but the cheap cache reads
const val = (t) => (S.metric === 'dollars' ? t.c : fresh(t));
const fmt = (v) => (S.metric === 'dollars' ? usdShort(v) : short(v));
const word = () => (S.metric === 'dollars' ? 'value' : 'new tokens');
const money = (t) => (t.u && !t.c ? '<span class="none">no price</span>' : usd(t.c) + (t.u ? '+' : ''));
const rangeOf = (p = S.page) => S.range[p] || 0;
const inRange = (day, p) => { const r = rangeOf(p); return !r || day >= daysBack(r - 1); };
function by(key, test = () => true) {
  const m = new Map();
  for (const u of S.data.use) { if (!test(u)) continue; const k = key(u); let t = m.get(k); if (!t) m.set(k, t = zero()); put(t, u); }
  return m;
}
const sum = (test) => by(() => 0, test).get(0) || zero();
// a model keeps its colour on every page: by all-time size
const colorOf = () => { const o = [...by((u) => u[2])].sort((a, b) => fresh(b[1]) - fresh(a[1])).map(([k]) => k); return (m) => COLORS[Math.min(o.indexOf(m), COLORS.length - 1)]; };

// ---- small parts
const card = (title, sub, inside, right = '') => `<section class="card"><h2>${title}<small>${sub}</small>${right ? `<em>${right}</em>` : ''}</h2>${inside}</section>`;
function rank(items, max = 8) {
  const top = items.slice(0, max), most = Math.max(1e-9, ...top.map(([, v]) => v));
  return `<div class="rank">${top.map(([k, v], i) => `<button data-project="${esc(k)}" title="${esc(k)}: its sessions"><span>${esc(k)}</span><u><i style="width:${(100 * v / most).toFixed(1)}%;background:${COLORS[i % COLORS.length]}"></i></u><em>${fmt(v)}</em></button>`).join('')}</div>`;
}
const nicest = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)); return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((x) => x * p).find((x) => x >= v) || v; };

// ---- charts, drawn to the size of their place
function drawBars(el) {
  const W = el.clientWidth, H = el.clientHeight, color = colorOf(), days = by((u) => u[1], (u) => inRange(u[1], 'Overview')), r = rangeOf('Overview');
  const first = r ? daysBack(r - 1) : [...days.keys()].sort()[0], keys = [];
  for (let d = asDay(first || dayKey(new Date())), end = dayKey(new Date()); dayKey(d) <= end; d.setDate(d.getDate() + 1)) keys.push(dayKey(d));
  const parts = by((u) => `${u[1]}|${u[2]}`, (u) => inRange(u[1], 'Overview')), models = [...new Set(S.data.use.map((u) => u[2]))];
  const top = nicest(Math.max(...keys.map((k) => (days.get(k) ? val(days.get(k)) : 0)), 1e-9)), L = 52, T = 8, B = H - 24, slot = (W - L) / keys.length, w = Math.max(1, Math.min(46, slot * 0.68)), step = Math.max(1, Math.ceil(54 / slot));
  let s = '';
  for (let i = 0; i <= 4; i++) { const y = B - (B - T) * i / 4; s += `<line x1="${L}" x2="${W}" y1="${y}" y2="${y}" stroke="#222837"/><text x="${L - 9}" y="${y + 4}" text-anchor="end">${fmt(top * i / 4)}</text>`; }
  s += '<g class="bars">';
  keys.forEach((k, i) => {
    const x = L + slot * i + (slot - w) / 2; let y = B, inner = '';
    for (const m of models) { const t = parts.get(`${k}|${m}`), h = t ? (B - T) * val(t) / top : 0; if (h > 0.2) { y -= h; inner += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${(h + 0.4).toFixed(1)}" fill="${color(m)}"/>`; } }
    s += `<g class="bar" data-tip="${k}"><rect x="${L + slot * i}" y="0" width="${slot}" height="${B}" fill="transparent"/><g clip-path="inset(0 round ${Math.min(5, w / 3)}px ${Math.min(5, w / 3)}px 0 0)">${inner}</g></g>`;
    if ((keys.length - 1 - i) % step === 0) s += `<text x="${x + w / 2}" y="${H - 5}" text-anchor="middle">${dayShort(k)}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${s}</g></svg>`;
}
function donut() {
  const color = colorOf(), all = [...by((u) => u[2], (u) => inRange(u[1], 'Overview'))].map(([m, t]) => [m, val(t)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]), total = all.reduce((a, [, v]) => a + v, 0) || 1;
  let at = 0, s = '';
  for (const [m, v] of all) { const part = 283 * v / total; s += `<circle cx="60" cy="60" r="45" fill="none" stroke="${color(m)}" stroke-width="17" stroke-dasharray="${Math.max(0.4, part - (all.length > 1 ? 1.2 : 0))} 283" stroke-dashoffset="${-at}" transform="rotate(-90 60 60)"/>`; at += part; }
  return `<div class="donut"><svg viewBox="0 0 120 120">${s}<text x="60" y="60" text-anchor="middle" style="fill:var(--fg);font-size:15px;font-weight:700">${fmt(all.reduce((a, [, v]) => a + v, 0))}</text><text x="60" y="73" text-anchor="middle" style="font-size:8px">${word()}</text></svg>
    <div class="legend">${all.slice(0, 7).map(([m, v]) => `<div><i style="background:${color(m)}"></i><span>${esc(modelName(S.data.models[m]))}</span><em>${v / total < 0.01 ? '<1' : Math.round(100 * v / total)}%</em></div>`).join('')}</div></div>`;
}
function startSizes() {
  const m = new Map();
  for (const c of S.data.chats) { if (!c.first) continue;   /* only placeholder messages: no start */ const a = m.get(c.day) || []; a.push(c.first); m.set(c.day, a); }
  return new Map([...m].map(([k, a]) => [k, a.reduce((x, y) => x + y, 0) / a.length]));
}
function drawTrend(el) {
  const W = el.clientWidth, H = el.clientHeight, m = startSizes(), keys = [...m.keys()].filter((k) => inRange(k, 'Overview')).sort();
  if (keys.length < 2) { el.innerHTML = '<p class="note">Two days with new sessions are needed for this line.</p>'; return; }
  const v = keys.map((k) => m.get(k)), top = nicest(Math.max(...v)), L = 46, T = 8, B = H - 22, p = v.map((x, i) => [L + 4 + (W - L - 10) * i / (v.length - 1), B - (B - T) * x / top]);
  // a smooth line that never goes past its own points
  const slope = p.map((q, i) => { if (!i || i === p.length - 1) return 0; const a = (q[1] - p[i - 1][1]) / (q[0] - p[i - 1][0]), b = (p[i + 1][1] - q[1]) / (p[i + 1][0] - q[0]); return a * b <= 0 ? 0 : 2 * a * b / (a + b); });
  let d = `M${p[0]}`;
  for (let i = 1; i < p.length; i++) { const h = (p[i][0] - p[i - 1][0]) / 3; d += `C${p[i - 1][0] + h},${p[i - 1][1] + slope[i - 1] * h} ${p[i][0] - h},${p[i][1] - slope[i] * h} ${p[i]}`; }
  let s = '<defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2dd4a7" stop-opacity=".32"/><stop offset="1" stop-color="#2dd4a7" stop-opacity="0"/></linearGradient></defs>';
  for (let i = 0; i <= 2; i++) { const y = B - (B - T) * i / 2; s += `<line x1="${L}" x2="${W}" y1="${y}" y2="${y}" stroke="#222837"/><text x="${L - 9}" y="${y + 4}" text-anchor="end">${short(top * i / 2)}</text>`; }
  s += `<path d="${d}L${p[p.length - 1][0]},${B}L${p[0][0]},${B}Z" fill="url(#g)"/><path d="${d}" fill="none" stroke="#2dd4a7" stroke-width="2.2"/><circle cx="${p[p.length - 1][0]}" cy="${p[p.length - 1][1]}" r="4.500" fill="#2dd4a7" stroke="#161a23" stroke-width="2"/>`;
  s += p.map((q, i) => `<rect data-start="${i}" x="${q[0] - (W - L) / p.length / 2}" y="0" width="${(W - L) / p.length}" height="${B}" fill="transparent" data-day="${keys[i]}" data-v="${Math.round(v[i])}"/>`).join('');
  s += `<text x="${L}" y="${H - 3}">${dayShort(keys[0])}</text><text x="${W}" y="${H - 3}" text-anchor="end">${dayShort(keys[keys.length - 1])}</text>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${s}</svg>`;
}

// ---- tables: cols [title, shown, sorted by, left]
function table(id, cols, rows, { start = 1, down = true, go = null, more = null } = {}) {
  const so = S.sort[id] || (S.sort[id] = { col: start, down }), c = cols[so.col];
  const sorted = [...rows].sort((a, b) => { const x = c[2](a), y = c[2](b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * (so.down ? -1 : 1); }), cut = sorted.slice(0, S.show);
  return `<div class="tablebox"><table data-table="${id}"><thead><tr>${cols.map((k, i) => `<th class="${k[3] ? 'l' : ''} ${i === so.col ? 'on' : ''}" aria-sort="${i === so.col ? (so.down ? 'descending' : 'ascending') : 'none'}"><button data-col="${i}">${k[0]}${i === so.col ? (so.down ? ' ▾' : ' ▴') : ''}</button></th>`).join('')}</tr></thead><tbody>${
    cut.map((r) => { const g = go ? go(r) : '', o = more && S.open === r.key; return `<tr class="${g ? 'go' : ''} ${o ? 'open' : ''}" ${g}>${cols.map((k) => `<td class="${k[3] ? 'l' : ''}">${k[1](r)}</td>`).join('')}</tr>${o ? `<tr class="more"><td colspan="${cols.length}">${more(r)}</td></tr>` : ''}`; }).join('')
  }</tbody></table></div>${sorted.length > cut.length ? `<div class="note"><button class="btn" data-show>Show all ${int(sorted.length)}</button></div>` : ''}`;
}
const NUM = [['New tokens', (r) => int(fresh(r.t)), (r) => fresh(r.t)], ['Cache reads', (r) => int(r.t.r), (r) => r.t.r], ['Output', (r) => int(r.t.o), (r) => r.t.o], ['Requests', (r) => int(r.t.n), (r) => r.t.n]];
const VALUE = ['Value', (r) => money(r.t), (r) => r.t.c];

// ---- pages
const PAGES = {
  Overview() {
    const D = S.data, now = Date.now() / 1000, today = sum((u) => u[1] === dayKey(new Date())), week = sum((u) => u[1] >= daysBack(6)), all = sum(), b = D.blocks[D.blocks.length - 1], live = b && now < b.start + BLOCK, left = live ? Math.ceil((b.start + BLOCK - now) / 60) : 0;
    const bt = live ? { i: b.use[0], w: b.use[1], r: b.use[2], o: b.use[3], n: b.use[4], c: b.use[5], u: b.use[6] } : zero(), total = fresh(all) + all.r;
    const tops = [[fmt(val(today)), `${word()} today`, 'var(--blue)'],
      [live ? fmt(val(bt)) : '–', live ? `this 5-hour block, ${left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min` : `${left} min`} left` : 'no 5-hour block running', 'var(--green)', live ? `<div class="run"><i style="width:${100 - left / 3}%"></i></div>` : ''],
      [fmt(val(week)), `${word()}, last 7 days`, 'var(--fg)'], [total ? `${Math.floor(100 * all.r / total)}%` : '–', 'of all tokens were cheap cache reads', 'var(--amber)'], [fmt(val(all)), `${word()} all time, ${int(D.chats.length)} sessions`, 'var(--fg)']];
    const m = startSizes(), lastDay = [...m.keys()].sort().pop(), proj = [...by((u) => D.chats[u[0]].project, (u) => inRange(u[1]))].map(([k, t]) => [k, val(t)]).sort((x, y) => y[1] - x[1]);
    return `<div class="tops">${tops.map(([big, small, col, x]) => `<div class="card top"><b style="color:${col}">${big}</b><span>${small}</span>${x || ''}</div>`).join('')}</div><div class="grid">${
      card(S.metric === 'dollars' ? 'Value per day' : 'New tokens per day', 'by model', '<div class="plot" id="bars"></div>')}${card('Where it goes', 'by model', donut())}${
      card('Start-up size', 'tokens a new session starts with, average per day', '<div class="plot" id="trend"></div>', lastDay ? `latest ${short(m.get(lastDay))}` : '')}${card('Biggest projects', word(), rank(proj, 6))}</div>`;
  },
  Projects() {
    const D = S.data, m = by((u) => D.chats[u[0]].project, (u) => inRange(u[1])), chats = new Map();
    for (const u of D.use) if (inRange(u[1])) { const p = D.chats[u[0]].project; (chats.get(p) || chats.set(p, new Set()).get(p)).add(u[0]); }
    const rows = [...m].map(([k, t]) => ({ key: k, t, n: chats.get(k).size }));
    return `<section class="card" style="flex:none"><h2>Biggest projects<small>${word()}</small></h2>${rank(rows.map((r) => [r.key, val(r.t)]).sort((a, b) => b[1] - a[1]))}</section>${
      table('projects', [['Project', (r) => esc(r.key), (r) => r.key, 1], ...NUM.slice(0, 2), ['Sessions', (r) => int(r.n), (r) => r.n], VALUE], rows, { go: (r) => `data-project="${esc(r.key)}"` })}`;
  },
  Days() {
    const m = startSizes(), rows = [...by((u) => u[1], (u) => inRange(u[1]))].map(([k, t]) => ({ key: k, t }));
    return table('days', [['Day', (r) => dayName(r.key), (r) => r.key, 1], ...NUM, ['Average start-up', (r) => (m.has(r.key) ? int(m.get(r.key)) : ''), (r) => m.get(r.key) || 0], VALUE], rows, { start: 0, go: (r) => `data-day="${r.key}"` });
  },
  Models() {
    const color = colorOf(), rows = [...by((u) => u[2], (u) => inRange(u[1]))].map(([k, t]) => ({ key: k, t }));
    return table('models', [['Model', (r) => `<i style="display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:9px;background:${color(r.key)}"></i>${esc(modelName(S.data.models[r.key]))}`, (r) => modelName(S.data.models[r.key]), 1], ...NUM, VALUE], rows)
      + (rows.some((r) => r.t.u) ? '<p class="note">"No price": Anthropic\'s price page does not list that model, so it is left out of the dollars.</p>' : '');
  },
  '5-hour blocks'() {
    const now = Date.now() / 1000, rows = S.data.blocks.filter((b) => inRange(dayKey(new Date(b.start * 1000)))).map((b) => ({ key: b.start, live: now < b.start + BLOCK, t: { i: b.use[0], w: b.use[1], r: b.use[2], o: b.use[3], n: b.use[4], c: b.use[5], u: b.use[6] } }));
    return table('blocks', [['Started', (r) => `${when(r.key)}${r.live ? '<small class="live">running</small>' : ''}`, (r) => r.key, 1], ...NUM, VALUE], rows, { start: 0 });
  },
  Sessions() {
    const D = S.data, test = (u) => inRange(u[1]) && (!S.project || D.chats[u[0]].project === S.project) && (!S.day || u[1] === S.day), q = S.find.trim().toLowerCase();
    const rows = [...by((u) => u[0], test)].map(([k, t]) => ({ key: k, t, c: D.chats[k] })).filter((r) => !q || `${r.c.name} ${r.c.project} ${r.c.id}`.toLowerCase().includes(q)), name = (r) => r.c.name || `Session ${r.c.id.slice(0, 8)}`;
    if (!rows.length) return '<div class="empty"><b>No sessions here</b>Try other words, or a longer time.</div>';
    return table('sessions', [['Session', (r) => `<span title="${esc(name(r))}">${esc(name(r))}</span>${S.project ? '' : `<small>${esc(r.c.project)}</small>`}`, name, 1], ['Last active', (r) => when(r.c.end), (r) => r.c.end], ['Start-up size', (r) => int(r.c.first), (r) => r.c.first], NUM[0], NUM[1], NUM[3], VALUE], rows, {
      start: 1, go: (r) => `data-chat="${r.key}"`, more: (r) => {
        const part = (t, list) => `<div><h3>${t}</h3>${list.map(([k, x]) => `<p><span>${k}</span><b>${fmt(val(x))}</b></p>`).join('')}</div>`, one = (u) => u[0] === r.key, days = [...by((u) => u[1], one)].sort((a, b) => (a[0] < b[0] ? 1 : -1));
        return `<div class="parts">${part(`By model, ${word()}`, [...by((u) => u[2], one)].sort((a, b) => val(b[1]) - val(a[1])).map(([k, t]) => [esc(modelName(D.models[k])), t]))}${part(`By day, ${word()}`, days.slice(0, 8).map(([k, t]) => [dayName(k), t]))}<div><h3>About it</h3><p><span>Project</span><b>${esc(r.c.project)}</b></p><p><span>Started</span><b>${when(r.c.start)}</b></p><p><span>Days used</span><b>${days.length}</b></p><p><span>Output tokens</span><b>${int(sum(one).o)}</b></p></div></div>`;
      } });
  },
};

// ---- drawing
function side() {
  $('#nav').innerHTML = Object.keys(PAGES).map((p) => `<button data-page="${p}" class="${p === S.page ? 'on' : ''}"><svg viewBox="0 0 18 18">${ICON[p]}</svg>${p}</button>`).join('');
  for (const b of $('#metric').children) b.classList.toggle('on', b.dataset.m === S.metric);
  $('#status').textContent = S.error ? `Could not read the logs: ${S.error}` : S.at ? `Updated ${clock(S.at / 1000)}` : '';
  const p = S.prices;
  $('#prices').textContent = p ? `Prices checked ${dayShort(dayKey(new Date(p.checked)))}${p.changed ? `, last change ${dayShort(dayKey(new Date(p.changed)))}` : ''}` : '';
  $('#prices').title = p && p.note ? `The last look at the price page failed: ${p.note}. The prices it has stay in use.` : 'From Anthropic\'s price page, looked at each time this app is opened. A changed price counts from the day it changed.';
}
function head() {
  $('#title').textContent = S.page;
  $('#crumbs').innerHTML = S.page !== 'Sessions' ? '' : [['project', S.project], ['day', S.day && dayName(S.day)]].filter(([, v]) => v).map(([k, v]) => `<div class="chip"><span>${esc(v)}</span><button data-clear="${k}" aria-label="Show all again">×</button></div>`).join('');
  const find = S.page === 'Sessions' ? `<input type="search" id="find" placeholder="Find a session or project" value="${esc(S.find)}">` : '';
  $('#tools').innerHTML = `${find}<div class="seg" id="range">${[['7 days', 7], ['30 days', 30], ['90 days', 90], ['All', 0]].map(([t, n]) => `<button data-r="${n}" class="${rangeOf() === n ? 'on' : ''}">${t}</button>`).join('')}</div><button class="btn ${S.busy ? 'busy' : ''}" id="refresh">Refresh</button>`;
}
function body() {
  const el = $('#body'), box = el.querySelector('.tablebox'), was = box && box.dataset.of === S.page ? box.scrollTop : 0;
  if (S.none) { el.innerHTML = '<div class="empty"><b>No Claude Code chats found on this PC</b>This app reads the logs Claude Code keeps in your user folder. Use Claude Code once, then press Refresh.</div>'; return; }
  if (!S.data) { const l = S.load; el.innerHTML = `<div class="empty"><b>Reading your chats</b><div class="load"><i style="width:${l ? (100 * l.done / Math.max(1, l.total)).toFixed(1) : 0}%"></i></div>${l ? `${int(l.file)} of ${int(l.files)} files` : 'The first time takes a little longer.'}</div>`; return; }
  el.innerHTML = PAGES[S.page]();
  const now = el.querySelector('.tablebox'); if (now) { now.dataset.of = S.page; now.scrollTop = was; }
  charts();
}
const charts = () => { if ($('#bars')) drawBars($('#bars')); if ($('#trend')) drawTrend($('#trend')); };
const draw = () => { side(); head(); body(); $('#tip').hidden = true; };
const go = (p, more = {}) => { Object.assign(S, { page: p, find: '', project: null, day: null, open: null, show: 200 }, more); draw(); $('#body').scrollTop = 0; };

document.addEventListener('click', (e) => {
  const t = e.target.closest('button, tr.go'); if (!t) return; const d = t.dataset;
  if (d.page) go(d.page);
  else if (d.m) { S.metric = d.m; keep('metric', d.m); draw(); }
  else if (d.r !== undefined) { S.range[S.page] = +d.r; keep('range', S.range); draw(); }
  else if (t.id === 'refresh') { S.busy = true; head(); window.usage.refresh(); }
  else if (d.clear) { S[d.clear] = null; draw(); }
  else if (d.show !== undefined) { S.show = 1e9; body(); }
  else if (d.col !== undefined) { const so = S.sort[t.closest('table').dataset.table], c = +d.col; if (so.col === c) so.down = !so.down; else { so.col = c; so.down = c !== 0 || S.page === 'Days' || S.page === '5-hour blocks'; } body(); }
  else if (d.project !== undefined) { S.range.Sessions = rangeOf(); go('Sessions', { project: d.project }); }
  else if (d.day) { S.range.Sessions = 0; go('Sessions', { day: d.day }); }
  else if (d.chat !== undefined) { const k = +d.chat; S.open = S.open === k ? null : k; body(); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'find') { S.find = e.target.value; S.show = 200; body(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'F5' || (e.ctrlKey && e.key === 'r')) $('#refresh').click(); if (e.ctrlKey && e.key === 'f') { if (S.page !== 'Sessions') go('Sessions'); $('#find').focus(); } });
document.addEventListener('mousemove', (e) => {
  const b = e.target.closest && e.target.closest('[data-tip], [data-start]'), tip = $('#tip');
  if (!b || !S.data) { tip.hidden = true; return; }
  if (b.dataset.tip) {
    const k = b.dataset.tip, color = colorOf(), t = sum((u) => u[1] === k), ms = [...by((u) => u[2], (u) => u[1] === k)].sort((x, y) => val(y[1]) - val(x[1]));
    tip.innerHTML = `<b>${dayName(k)}</b>${ms.map(([m, x]) => `<p><span><i style="background:${color(m)}"></i>${esc(modelName(S.data.models[m]))}</span><em>${fmt(val(x))}</em></p>`).join('')}<p><span>New tokens</span><em>${int(fresh(t))}</em></p><p><span>Cache reads</span><em>${int(t.r)}</em></p><p><span>Requests</span><em>${int(t.n)}</em></p><p><span>Value</span><em>${usd(t.c)}</em></p>`;
  } else tip.innerHTML = `<b>${dayName(b.dataset.day)}</b><p><span>Average start-up</span><em>${int(+b.dataset.v)}</em></p>`;
  tip.hidden = false;
  tip.style.left = `${Math.min(e.clientX + 16, innerWidth - tip.offsetWidth - 12)}px`; tip.style.top = `${Math.max(8, Math.min(e.clientY - 40, innerHeight - tip.offsetHeight - 12))}px`;
});
let wait; new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(charts, 60); }).observe($('#body'));

window.usage.onNews((m) => {
  if (m.kind === 'progress') { S.load = m; if (!S.data) body(); return; }
  if (m.kind === 'prices') { S.prices = m; side(); return; }
  S.error = m.kind === 'error' ? m.text : ''; S.none = m.kind === 'none' && !S.data; if (m.at) S.at = m.at;
  const busy = S.busy; S.busy = false;
  if (m.kind === 'data') { S.data = m.data; const typing = document.activeElement && document.activeElement.id === 'find'; side(); if (!typing) head(); body(); } else { side(); if (busy) head(); if (S.none) body(); }
});
setInterval(() => { if (S.data && S.page === 'Overview' && !document.hidden) body(); }, 60000);   // the time left in a block, and midnight
draw();
window.usage.ready();
