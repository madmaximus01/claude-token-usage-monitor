// The program's own check (build.mjs): every page in tokens and dollars, once, without a window on the screen. The report and pictures go
// next to the file named in CLAUDE_USAGE_SELFTEST. Not part of what a user meets.
'use strict';
const fs = require('fs');
module.exports = async ({ app, win, file, state }) => {
  const out = { errors: [], pages: {} }, wait = (ms) => new Promise((r) => setTimeout(r, ms)), run = (s) => win.webContents.executeJavaScript(s);
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') out.errors.push(e.message); });
  win.webContents.on('render-process-gone', (e, d) => out.errors.push(`page gone: ${d.reason}`));
  try {
    const end = Date.now() + 200000;
    while (!state().last && Date.now() < end && !(await run('S.none'))) await wait(200);
    await wait(2500);
    const shot = async (n) => fs.writeFileSync(file.replace(/\.json$/, `_${n}.png`), (await win.webContents.capturePage()).toPNG());
    if (await run('S.none')) { out.none = await run('document.querySelector("#body").innerText'); await shot('none'); }
    else {
      for (const m of ['dollars', 'tokens']) for (const p of await run('Object.keys(PAGES)')) {
        await run(`document.querySelector('[data-m=${m}]').click(); [...document.querySelectorAll('[data-page]')].find((b) => b.dataset.page === ${JSON.stringify(p)}).click()`);
        await wait(350);
        out.pages[`${p} ${m}`] = await run(`({ rows: document.querySelectorAll('tbody tr').length, text: document.querySelector('#body').innerText.slice(0, 160), bad: /NaN|undefined|Infinity|\\[object/.test(document.querySelector('main').innerText), wide: document.documentElement.scrollWidth > innerWidth })`);
        await shot(`${m}_${p.replace(/\W+/g, '_')}`);
      }
      // the clicks: a project to its sessions, one opened, the search, every column, the time chips
      await run(`[...document.querySelectorAll('[data-page]')].find((b) => b.dataset.page === 'Projects').click(); document.querySelector('tr.go').click()`);
      out.project = await run(`({ page: S.page, chip: document.querySelector('#crumbs').innerText, rows: document.querySelectorAll('tbody tr').length })`);
      await run(`document.querySelector('tr.go').click()`);
      out.opened = await run(`document.querySelector('tr.more').innerText.slice(0, 200)`);
      await wait(400); await shot('opened');
      out.sorted = await run(`[...document.querySelectorAll('th button')].map((b, i) => { document.querySelectorAll('th button')[i].click(); return document.querySelector('th.on').innerText; })`);
      out.found = await run(`(() => { const f = document.querySelector('#find'); f.value = 'zzz-not-there'; f.dispatchEvent(new Event('input', { bubbles: true })); return document.querySelector('#body').innerText; })()`);
      out.ranges = await run(`(() => { document.querySelector('[data-page=Overview]').click(); return [7, 30, 90, 0].map((n) => { document.querySelector('[data-r="' + n + '"]').click(); return document.querySelectorAll('.bar').length; }); })()`);
      await wait(200); await shot('all_time');
      out.tip = await run(`(() => { const b = [...document.querySelectorAll('.bar')].pop(); b.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 700, clientY: 300 })); return document.querySelector('#tip').innerText; })()`);
      await run(`document.querySelector('[data-r="30"]').click()`);
      out.data = { chats: state().last.data.chats.length, names: state().last.data.chats.map((c) => c.name).slice(0, 5), projects: [...new Set(state().last.data.chats.map((c) => c.project))].slice(0, 5) };
    }
    out.prices = { checked: state().book.checked, changed: state().book.changed, note: state().priceNote, models: Object.keys(state().book.models).length, side: await run('document.querySelector("#foot").innerText') };
  } catch (e) { out.errors.push(e.stack); }
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  app.exit(0);
};
