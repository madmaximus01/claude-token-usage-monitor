// Makes the one-file "Claude Token Usage Monitor.exe":   node build.mjs <work folder> [folder to put it in] ...
// Needs `npm install` first, and the C# compiler every Windows has. The same file
// serves everyone (the program reads the logs of whoever starts it). The build stops if a personal word is in what it packs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), TOOLS = HERE;
const require = createRequire(path.join(TOOLS, 'package.json'));
const { packager } = require('@electron/packager'), { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
const CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', NAME = 'Claude Token Usage Monitor';
const [work, ...to] = process.argv.slice(2);
if (!work) { console.error('node build.mjs <work folder> [folder to put it in] ...'); process.exit(1); }
const W = path.resolve(work); fs.rmSync(path.join(W, 'out'), { recursive: true, force: true }); fs.mkdirSync(W, { recursive: true });

const electronVersion = JSON.parse(fs.readFileSync(path.join(TOOLS, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
const [dir] = await packager({ dir: path.join(HERE, 'app'), out: path.join(W, 'out'), platform: 'win32', arch: 'x64', electronVersion, overwrite: true, asar: true, prune: false, quiet: true, name: NAME, executableName: NAME,
  icon: path.join(HERE, 'icon.ico'), win32metadata: { CompanyName: NAME, ProductName: NAME, FileDescription: NAME, OriginalFilename: `${NAME}.exe` } });
await flipFuses(path.join(dir, `${NAME}.exe`), { version: FuseVersion.V1, [FuseV1Options.RunAsNode]: false, [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false, [FuseV1Options.EnableNodeCliInspectArguments]: false });
// not used by this program: Electron's words in 53 other languages, and the shader compiler of WebGPU
for (const f of fs.readdirSync(path.join(dir, 'locales'))) if (!/^en-(US|GB)\.pak$/.test(f)) fs.rmSync(path.join(dir, 'locales', f));
for (const f of ['dxcompiler.dll', 'dxil.dll']) fs.rmSync(path.join(dir, f), { force: true });

// this PC's own words (user folder, PC name, Git's name and address) must be nowhere in it
const git = (k) => { try { return execFileSync('git', ['config', k], { encoding: 'utf8' }); } catch { return ''; } };
const words = [...new Set([os.userInfo().username, os.hostname(), ...git('user.name').split(/\s+/), ...git('user.email').split(/[@.\s]+/)].map((s) => s.trim().toLowerCase()))].filter((s) => s.length > 4 && !['gmail', 'claude', 'users'].includes(s));
const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort(), hash = crypto.createHash('sha256'), bad = [];
for (const f of files) {
  const b = fs.readFileSync(f), low = b.toString('latin1').toLowerCase(); hash.update(path.relative(dir, f)).update(b);
  for (const w of words) if (low.includes(w) || low.includes([...w].join('\0'))) bad.push(`${path.relative(dir, f)}`);
}
if (bad.length) { console.error('a personal word is in:', bad); process.exit(1); }
const version = hash.digest('hex').slice(0, 12);

fs.rmSync(path.join(W, 'app.zip'), { force: true });
execFileSync('C:\\Windows\\System32\\tar.exe', ['-a', '-c', '-f', path.join(W, 'app.zip'), '--options', 'zip:compression-level=9', '-C', dir, ...fs.readdirSync(dir)]);
fs.writeFileSync(path.join(W, 'launcher.cs'), fs.readFileSync(path.join(HERE, 'launcher.cs'), 'utf8').replace('@VERSION@', version));
fs.copyFileSync(path.join(HERE, 'icon.ico'), path.join(W, 'icon.ico'));
execFileSync(CSC, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/debug-', '/win32icon:icon.ico', '/resource:app.zip,app.zip', '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', `/out:${NAME}.exe`, 'launcher.cs'], { cwd: W, stdio: 'inherit' });
const exe = path.join(W, `${NAME}.exe`);
console.log(`${files.length} files, ${(fs.statSync(exe).size / 1e6).toFixed(0)} MB, version ${version}, looked for ${words.length} personal words: none`);
for (const d of to) { fs.mkdirSync(d, { recursive: true }); fs.copyFileSync(exe, path.join(d, `${NAME}.exe`)); console.log('put in', d); }
