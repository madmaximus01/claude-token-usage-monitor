// What a million tokens cost, per model: [input, cache write kept 5 minutes, cache write kept 1 hour, cache read, output],
// in dollars. The list below is Anthropic's price page as it stood on DATE; the program looks at that page each time it is
// opened (main.js) and keeps what it finds in prices.json, with the day a price changed, so a message always counts at the price
// of its own day. Fast mode costs double. A model without a known price is left out of the dollars.
'use strict';
const PAGE = 'https://platform.claude.com/docs/en/about-claude/pricing.md';
const DATE = '2026-12-29';
const std = (i, o, read = 0.1) => [i, i * 1.25, i * 2, +(i * read).toFixed(6), o];
const LIST = {
  'fable-5-2': { p: std(8, 40, 0.025) }, 'mythos-5-2': { p: std(8, 40, 0.025) }, 'fable-5-1': { p: std(10, 50, 0.025) }, 'mythos-5-1': { p: std(10, 50, 0.025) },
  'fable-5': { p: std(10, 50) }, 'mythos-5': { p: std(10, 50) },
  'opus-5-6': { p: std(4, 20, 0.05) }, 'opus-5-5': { p: std(4, 20, 0.05) }, 'opus-5': { p: std(5, 25) }, 'opus-4-8': { p: std(5, 25) },
  'opus-4-7': { p: std(5, 25) }, 'opus-4-6': { p: std(5, 25) }, 'opus-4-5': { p: std(5, 25) }, 'opus-4-1': { p: std(15, 75) }, 'opus-4': { p: std(15, 75) },
  'sonnet-5-6': { p: std(2, 10, 0.05) }, 'sonnet-5-5': { p: std(2, 10, 0.05) }, 'sonnet-5': { p: std(2, 10) }, 'sonnet-4-6': { p: std(3, 15) },
  'sonnet-4-5': { p: std(3, 15) }, 'sonnet-4': { p: std(3, 15) },
  'haiku-5-5': { p: std(0.1, 0.5), over: 100000, long: std(0.5, 2.5) }, 'haiku-4-5': { p: std(1, 5) },
};

// "claude-opus-4-20250514", "us.anthropic.claude-opus-5-6-v1:0", "claude-3-5-haiku-20241022" -> "opus-4", "opus-5-6", "haiku-3-5"
const ver = (a, b) => `${+a}${b && +b ? `-${+b}` : ''}`;
function key(id) {
  let m = /claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(String(id));
  if (m) return `${m[1]}-${ver(m[2], m[3])}`;
  m = /claude-(\d{1,2})(?:-(\d{1,2}))?-([a-z]+)/.exec(String(id));
  return m ? `${m[3]}-${ver(m[1], m[2])}` : null;
}
// "claude-opus-5-6" -> "Opus 5.6"
function modelName(id) {
  const k = key(id);
  if (!k) return String(id).replace(/^claude-/, '');
  const [n, ...v] = k.split('-');
  return n[0].toUpperCase() + n.slice(1) + ' ' + v.join('.');
}

// the price page's first model table -> {models: like LIST}; throws when the page does not look as expected, and nothing changes then
function readPage(text) {
  const lines = String(text).split(/\r?\n/), cells = (l) => l.split('|').slice(1, -1).map((s) => s.trim());
  const at = lines.findIndex((l) => { const c = cells(l).map((s) => s.toLowerCase()); return c.length === 6 && c[0] === 'model' && /input/.test(c[1]) && /5m/.test(c[2]) && /1h/.test(c[3]) && /hit|read/.test(c[4]) && /output/.test(c[5]); });
  if (at < 0) throw new Error('its table was not found');
  const models = {};
  for (let i = at + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) {
    const c = cells(lines[i]), name = /^Claude ([A-Z][a-z]+) (\d{1,2})(?:\.(\d{1,2}))?/.exec(c[0]);
    if (!name || c.length !== 6) continue;
    const p = c.slice(1).map((s) => { const m = /^\$\s*([\d.,]+)\s*(?:USD\s*)?\/\s*MTok/i.exec(s); return m ? +m[1].replace(/,/g, '') : NaN; });
    if (p.some((x) => !(x > 0 && x < 2000)) || !(p[3] < p[0] && p[0] < p[1] && p[1] < p[2] && p[0] < p[4])) throw new Error(`the prices of ${name[0]} make no sense`);
    const k = `${name[1].toLowerCase()}-${ver(name[2], name[3])}`, m = models[k] = models[k] || {}, over = /prompts over ([\d,]+)/i.exec(c[0]);
    if (over) { m.over = +over[1].replace(/,/g, ''); m.long = p; } else m.p = p;
  }
  for (const [k, m] of Object.entries(models)) if (!m.p) delete models[k];
  if (Object.keys(models).length < 5) throw new Error('too few models in its table');
  return models;
}

// book: {checked: ms, changed: ms, models: {key: [{from: seconds, p, over, long}, ...]}}, oldest first
const flat = (m) => JSON.stringify([m.p, m.over || 0, m.long || 0]);
const firstBook = () => ({ checked: Date.parse(DATE), changed: 0, models: Object.fromEntries(Object.entries(LIST).map(([k, m]) => [k, [{ from: 0, ...m }]])) });
// a new model counts from its first message on; a changed price from now on
function merge(book, models, now = Date.now()) {
  const out = { checked: now, changed: book.changed || 0, models: { ...book.models } };
  let news = 0;
  for (const [k, m] of Object.entries(models)) {
    const had = out.models[k];
    if (!had) { out.models[k] = [{ from: 0, ...m }]; news++; }
    else if (flat(had[had.length - 1]) !== flat(m)) { out.models[k] = [...had, { from: now / 1000, ...m }]; news++; }
  }
  if (news) out.changed = now;
  return { book: out, news };
}
// a kept book from a file; the program's own list is added where it knows more
function openBook(j) {
  const mine = firstBook();
  if (!j || !j.models || typeof j.models !== 'object') return mine;
  for (const v of Object.values(j.models)) if (!Array.isArray(v) || !v.length || v.some((m) => !Array.isArray(m.p) || m.p.length !== 5 || m.p.some((x) => !(x > 0)))) return mine;
  return { checked: +j.checked || 0, changed: +j.changed || 0, models: { ...mine.models, ...j.models } };
}

let BOOK = firstBook();
const useBook = (b) => { BOOK = openBook(b); };

// one message's dollars at the price of its time, or null: no known price
function cost(model, time, input, write, write1h, read, output, fast) {
  const all = BOOK.models[key(model)];
  if (!all) return null;
  let m = all[0];
  for (const x of all) if (x.from <= time) m = x;
  const p = m.over && input + write + read > m.over ? m.long : m.p, w1 = Math.min(write1h, write);
  const c = (input * p[0] + (write - w1) * p[1] + w1 * p[2] + read * p[3] + output * p[4]) / 1e6;
  return fast ? c * 2 : c;
}
module.exports = { PAGE, LIST, DATE, key, modelName, readPage, merge, openBook, firstBook, useBook, cost };
