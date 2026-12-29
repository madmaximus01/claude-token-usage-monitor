// The thread that reads the logs, so the window never waits.
'use strict';
const { parentPort, workerData } = require('worker_threads');
const { Logs, logFiles } = require('./logs.js');
const { useBook } = require('./prices.js');
let logs = null, again = false;
useBook(workerData.book);
const answer = () => parentPort.postMessage({ kind: 'data', data: logs.add(), at: Date.now() });
parentPort.on('message', (m) => {
  try {
    if (m.save) { if (logs) logs.save(); parentPort.postMessage({ kind: 'saved' }); return; }
    if (m.book) { useBook(m.book); if (logs) answer(); return; }
    if (!logFiles().length) { parentPort.postMessage({ kind: 'none' }); return; }
    logs = logs || new Logs(workerData.cache);
    const news = logs.look((p) => parentPort.postMessage({ kind: 'progress', ...p }));
    if (news || m.all || again) answer(); else parentPort.postMessage({ kind: 'same', at: Date.now() });
    again = false;
  } catch (e) { again = true; parentPort.postMessage({ kind: 'error', text: String((e && e.message) || e) }); }
});
