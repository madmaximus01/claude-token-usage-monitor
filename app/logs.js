// Reads Claude Code's own session logs and adds them up. No window code here: reader.js runs it in a thread, and it can be
// run with plain Node.js too (test/check.mjs). Only what was added to a log since the last look is read again.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { cost } = require('./prices.js');

const VERSION = 1;
const BLOCK = 5 * 3600;
const HOME = os.homedir();
const logHomes = () => {
  const own = (process.env.CLAUDE_CONFIG_DIR || '').split(',').map((s) => s.trim()).filter(Boolean);
  return (own.length ? own : ['~/.claude', '~/.config/claude']).map((h) => path.join(h.replace(/^~/, HOME), 'projects'));
};

// <home>/projects/<folder>/<chat>.jsonl, and the helpers a chat started: <folder>/<chat>/subagents/*.jsonl
function logFiles() {
  const out = [];
  const list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  for (const top of logHomes()) for (const f of list(top)) {
    if (!f.isDirectory()) continue;
    const dir = path.join(top, f.name);
    for (const e of list(dir)) {
      if (e.isFile() && e.name.endsWith('.jsonl')) out.push({ file: path.join(dir, e.name), chat: e.name.slice(0, -6), helper: false });
      else if (e.isDirectory()) for (const s of list(path.join(dir, e.name, 'subagents'))) if (s.name.endsWith('.jsonl')) out.push({ file: path.join(dir, e.name, 'subagents', s.name), chat: e.name, helper: true });
    }
  }
  return out;
}

const PROJECT = /[Cc]laude(?:\\\\+|\/+)projects(?:\\\\+|\/+)([A-Za-z0-9_-]{2,40})/g;
const B = (s) => Buffer.from(s);
const TOOL = B('"tool_use"'), ROJ = B('rojects'), TITLE1 = B('"custom-title"'), TITLE2 = B('"ai-title"'), USAGE = B('"usage"'), ASSIST = B('"assistant"');

// one log's findings so far: rows by message id [seconds, model, input, write, read, output, id, write kept 1 h, fast], the
// project folders it touched, and its name and folder. end: how far it was read; tail: the bytes before that, to know it again
const fresh = () => ({ end: 0, tail: '', size: 0, time: 0, rows: new Map(), topics: {}, info: {} });

function line(c, buf) {
  if (buf.includes(TOOL) && buf.includes(ROJ)) {
    for (const m of buf.toString('utf8').matchAll(PROJECT)) {
      const n = m[1].toLowerCase();
      if (!/^([a-z]--|-)/.test(n)) c.topics[n] = (c.topics[n] || 0) + 1;       // (that is Claude's own log folder, no project)
    }
  }
  const head = buf.subarray(0, 200);
  if (head.includes(TITLE1) || head.includes(TITLE2)) {                         // the chat's name; one typed by hand wins
    let d; try { d = JSON.parse(buf.toString('utf8')); } catch { return; }
    if (d.type === 'custom-title' && d.customTitle) { c.info.title = d.customTitle; c.info.typed = true; }
    else if (d.type === 'ai-title' && d.aiTitle && !c.info.typed) c.info.title = d.aiTitle;
    return;
  }
  if (!buf.includes(USAGE) || !buf.includes(ASSIST)) return;
  let d; try { d = JSON.parse(buf.toString('utf8')); } catch { return; }
  const m = d.message, u = m && m.usage;
  if (d.type !== 'assistant' || !u || typeof u !== 'object') return;
  const t = Date.parse(d.timestamp) / 1000;
  if (!Number.isFinite(t)) return;
  if (d.cwd && !c.info.cwd) c.info.cwd = d.cwd;
  const id = String(m.id || d.uuid || t), cc = (u.cache_creation && typeof u.cache_creation === 'object') ? u.cache_creation : {};
  const row = [t, m.model || '?', u.input_tokens || 0, u.cache_creation_input_tokens || 0, u.cache_read_input_tokens || 0, u.output_tokens || 0, id,
    cc.ephemeral_1h_input_tokens || 0, u.speed === 'fast' ? 1 : 0];
  const old = c.rows.get(id);
  if (old) {                                                                    // a message written in parts: its first time, its largest counts
    row[0] = Math.min(row[0], old[0]);
    for (const i of [2, 3, 4, 5, 7, 8]) row[i] = Math.max(row[i], old[i]);
  }
  c.rows.set(id, row);
}

// reads on from where it stopped; from the start if the file is not the one it knew
function readOn(file, c, size) {
  const fd = fs.openSync(file, 'r');
  try {
    if (c.end) {
      const n = Math.min(64, c.end), b = Buffer.alloc(n);
      fs.readSync(fd, b, 0, n, c.end - n);
      if (size < c.end || b.toString('base64') !== c.tail) c = fresh();
    }
    const chunk = Buffer.allocUnsafe(4 << 20);
    let at = c.end, rest = [], got;
    while ((got = fs.readSync(fd, chunk, 0, chunk.length, at)) > 0) {
      at += got;
      let from = 0, nl;
      while ((nl = chunk.indexOf(10, from)) >= 0 && nl < got) {
        const piece = chunk.subarray(from, nl);
        line(c, rest.length ? Buffer.concat([...rest, piece]) : piece);
        rest = []; from = nl + 1; c.end = at - got + from;
      }
      if (from < got) rest.push(Buffer.from(chunk.subarray(from, got)));
    }
    // a last line without its line end: whole ones count (Claude Code may be done with the file), and are read again next time
    if (rest.length) line(c, Buffer.concat(rest));
    const n = Math.min(64, c.end), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, c.end - n);
    c.tail = b.toString('base64');
  } finally { fs.closeSync(fd); }
  return c;
}

const GENERAL = 'General (no project files)';
const nice = (s) => s.replace(/[_-]/g, ' ').toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
// the most-touched folder under a Claude\projects folder, else the folder the chat was started in
function projectName(topics, cwd) {
  let best = null;
  for (const [k, v] of Object.entries(topics)) if (!best || v > topics[best]) best = k;
  if (best) return nice(best);
  const p = String(cwd || '').replace(/\\/g, '/').replace(/\/+$/, ''), name = p.split('/').pop();
  if (!name || name.endsWith(':') || name.toLowerCase() === 'claude' || p.toLowerCase() === HOME.replace(/\\/g, '/').toLowerCase()) return GENERAL;
  return nice(name);
}

class Logs {
  constructor(cacheFile) {
    this.cacheFile = cacheFile; this.known = new Map(); this.saved = 0;
    try {
      const j = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (j.version === VERSION) for (const [f, c] of Object.entries(j.files)) this.known.set(f, { ...c, rows: new Map(c.rows.map((r) => [r[6], r])) });
    } catch { /* a first start, or a damaged file: all is read again */ }
  }
  save() {
    fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
    const files = {};
    for (const [f, c] of this.known) files[f] = { ...c, rows: [...c.rows.values()] };
    const tmp = `${this.cacheFile}.new`;
    fs.writeFileSync(tmp, JSON.stringify({ version: VERSION, files }));
    fs.renameSync(tmp, this.cacheFile);
    this.saved = Date.now();
  }
  // -> true when something is new
  look(progress = () => {}) {
    const files = logFiles(), todo = [], now = new Map();
    let total = 0, done = 0, told = 0, changed = false;
    for (const f of files) {
      let st; try { st = fs.statSync(f.file); } catch { continue; }
      const c = this.known.get(f.file);
      now.set(f.file, c || fresh());
      if (!c || c.size !== st.size || c.time !== st.mtimeMs) { todo.push([f, st]); total += Math.max(1, st.size - (c ? c.end : 0)); }
    }
    todo.forEach(([f, st], i) => {
      const was = now.get(f.file), from = was.end;
      try {
        const c = readOn(f.file, was, st.size);
        c.size = st.size; c.time = st.mtimeMs;
        now.set(f.file, c); changed = true;
      } catch { /* in use for a moment: next time */ }
      done += Math.max(1, st.size - from);
      if (Date.now() - told > 120) { told = Date.now(); progress({ done, total, file: i + 1, files: todo.length }); }
    });
    if (now.size !== this.known.size) changed = true;
    this.known = now; this.files = files;
    if (changed && (todo.length > 3 || Date.now() - this.saved > 300000)) this.save();
    return changed || !this.summary;
  }
  // everything the pages show, small enough to hand over: one record per chat, day and model
  add() {
    const chats = new Map();
    for (const f of this.files) {
      const c = this.known.get(f.file);
      if (!c || !c.rows.size) continue;
      const s = chats.get(f.chat) || { rows: [], topics: {}, info: {} };
      chats.set(f.chat, s);
      for (const r of c.rows.values()) s.rows.push(r);
      if (!f.helper) s.info = c.info;
      for (const [k, v] of Object.entries(c.topics)) s.topics[k] = (s.topics[k] || 0) + v;
    }
    for (const s of chats.values()) s.rows.sort((a, b) => a[0] - b[0]);
    // a chat that was carried on in a new file has its old messages in both: each message counts once, in its earliest chat
    const seen = new Set(), out = { chats: [], use: [], blocks: [], models: [] }, all = [], models = new Map();
    const dayOf = (t) => { const d = new Date(t * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    for (const [id, s] of [...chats].sort((a, b) => a[1].rows[0][0] - b[1].rows[0][0])) {
      const rows = s.rows.filter((r) => !seen.has(r[6]) && seen.add(r[6]));
      if (!rows.length) continue;
      const n = out.chats.length, r0 = rows[0], per = new Map();
      out.chats.push({ id, name: s.info.title || '', project: projectName(s.topics, s.info.cwd), start: r0[0], end: rows[rows.length - 1][0], first: r0[2] + r0[3] + r0[4], day: dayOf(r0[0]) });
      for (const r of rows) {
        if (r[1] === '<synthetic>') continue;                                  // Claude Code's own placeholder, no real tokens
        if (!models.has(r[1])) models.set(r[1], models.size);
        const day = dayOf(r[0]), m = models.get(r[1]), k = `${day}|${m}`, c = cost(r[1], r[0], r[2], r[3], r[7], r[4], r[5], r[8]);
        let u = per.get(k);
        if (!u) { u = [n, day, m, 0, 0, 0, 0, 0, 0, 0]; per.set(k, u); out.use.push(u); }
        u[3] += r[2]; u[4] += r[3]; u[5] += r[4]; u[6] += r[5]; u[7]++; if (c === null) u[9] += r[2] + r[3] + r[4] + r[5]; else u[8] += c;
        all.push([r[0], m, r, c]);
      }
    }
    out.models = [...models.keys()];
    // 5-hour blocks: one starts at the full hour of its first message; a new one after 5 hours, or after 5 hours of nothing
    all.sort((a, b) => a[0] - b[0]);
    let cur = null, last = 0;
    for (const [t, m, r, c] of all) {
      if (!cur || t >= cur.start + BLOCK || t - last >= BLOCK) {
        const h = new Date(t * 1000); h.setMinutes(0, 0, 0);
        cur = { start: h.getTime() / 1000, use: [0, 0, 0, 0, 0, 0, 0], last: 0 }; out.blocks.push(cur);
      }
      const u = cur.use; u[0] += r[2]; u[1] += r[3]; u[2] += r[4]; u[3] += r[5]; u[4]++; if (c === null) u[6] += r[2] + r[3] + r[4] + r[5]; else u[5] += c;
      cur.last = last = t;
    }
    this.summary = true;
    return out;
  }
}
module.exports = { Logs, logFiles, logHomes, projectName, nice, GENERAL };
