// bridge.mjs: connects the DreamStudio page to the Claude Code CLI on this computer.
// Usage: put this file next to index.html (in your "builder" folder) and run "node bridge.mjs".
// Then open http://localhost:8787, or open the page from your own local site (http://localhost/...,
// http://anything.localhost/...) with the page's Bridge address set to http://localhost:8787.
// Needs Node 18+ and Claude Code CLI ("claude") installed and signed in.
//
// Settings (optional environment variables):
//   OUT_DIR        where builds are written. Default: this folder if it is named "builder", otherwise ../builder
//   WORLD_DIR      other scenes Claude Code may read and reuse. Default: ../goals/world
//   ALLOWED_TOOLS  commands a build may run without asking, separated by commas. Default: node, npx and npm
//   PORT           default 8787
//   CLAUDE_BIN     path to the claude command. Default: claude
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, mkdir, writeFile, stat, readdir } from 'node:fs/promises';
import { existsSync, createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const OUT = path.resolve(process.env.OUT_DIR || (path.basename(HERE) === 'builder' ? HERE : path.join(HERE, '..', 'builder')));
const WORLD = path.resolve(process.env.WORLD_DIR || path.join(HERE, '..', 'goals', 'world'));
const TOOLS = (process.env.ALLOWED_TOOLS || 'Bash(node *),Bash(npx *),Bash(npm *)').split(',').map(s => s.trim()).filter(Boolean);
const CLAUDE = process.env.CLAUDE_BIN || 'claude';
const WIN = process.platform === 'win32';
const MAX_BODY = 10 * 1024 * 1024;
const MODES = new Set(['acceptEdits', 'plan']);
// Only local names: localhost, anything.localhost, 127.0.0.1 and [::1], on any port.
const LOCAL = /^(localhost|([a-z0-9-]+\.)+localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const originOk = o => { try { const u = new URL(o); return /^https?:$/.test(u.protocol) && LOCAL.test(u.host); } catch { return false; } };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' };
const jobs = new Map(); // folder name -> { child, log, listeners, done }

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function run(args, opts) {
  const a = WIN ? args.map(x => (/[\s"()*]/.test(x) ? '"' + x.replace(/"/g, '') + '"' : x)) : args;
  return spawn(CLAUDE, a, { ...opts, shell: WIN });
}
function stopJob(job) {
  if (!job || job.done || !job.child.pid) return;
  if (WIN) spawn('taskkill', ['/pid', String(job.child.pid), '/T', '/F']); // also stops what Claude Code started
  else job.child.kill('SIGTERM');
}

// Turn Claude Code's stream-json events into short readable lines.
const firstLine = c => (Array.isArray(c) ? c.map(x => x.text || '').join(' ') : String(c ?? '')).trim().split('\n')[0].slice(0, 160);
function hint(i = {}) {
  if (i.command) return ': ' + String(i.command).slice(0, 140);
  if (i.file_path) return ': ' + path.basename(String(i.file_path));
  if (i.description) return ': ' + String(i.description).slice(0, 100);
  if (i.pattern) return ': ' + String(i.pattern).slice(0, 80);
  return '';
}
// The cost Claude Code reports is priced at API rates. It is only charged when the run used an API key:
// on a subscription (apiKeySource "none" in the init event) it counts toward the plan's usage limits instead.
function costText(usd, keySource) {
  const amt = '$' + usd.toFixed(2);
  if (keySource === 'none') return ` · API-equivalent ${amt} (not billed on a subscription)`;
  if (keySource) return ` · ${amt} billed to the API key`;
  return ` · API-equivalent ${amt}`;
}
function fmt(ev, run = {}) {
  if (ev.type === 'system' && ev.subtype === 'init') { run.keySource = ev.apiKeySource; return `[claude] started${ev.model ? ' · ' + ev.model : ''}\n`; }
  if (ev.type === 'assistant') return (ev.message?.content || []).map(c => c.type === 'text' && c.text.trim() ? c.text.trim() + '\n' : c.type === 'tool_use' ? `→ ${c.name}${hint(c.input)}\n` : '').join('');
  if (ev.type === 'user') return (ev.message?.content || []).filter(c => c.type === 'tool_result' && c.is_error).map(c => `  ✗ ${firstLine(c.content)}\n`).join('');
  if (ev.type === 'result') {
    const min = ev.duration_ms ? ` in ${Math.max(1, Math.round(ev.duration_ms / 60000))} min` : '';
    const cost = typeof ev.total_cost_usd === 'number' ? costText(ev.total_cost_usd, run.keySource) : '';
    return `\n[claude] ${ev.subtype === 'success' ? 'done' : ev.subtype}${min}${cost}\n`;
  }
  return '';
}

// Starts Claude Code in the build folder. A follow-up (after mockups are picked) resumes the same session.
function startJob(name, dir, stdinText, job, followUp = null) {
  const worldOk = existsSync(WORLD);
  const instruction = followUp ? followUp.instruction : 'Build what prompt.md describes, in this folder. The same text is on stdin and the form settings are in config.json.' +
    (worldOk ? ` Other finished scenes are in ${WORLD}: read them for ideas and reusable modules, but do not change anything there.` : '');
  const args = ['-p', instruction, '--output-format', 'stream-json', '--verbose',
    '--permission-mode', MODES.has(job.permissionMode) ? job.permissionMode : 'acceptEdits'];
  if (followUp) args.push(...(followUp.session ? ['--resume', followUp.session] : ['--continue']));
  if (/^[a-z0-9.-]+$/i.test(job.model || '')) args.push('--model', job.model);
  if (TOOLS.length) args.push('--allowedTools', ...TOOLS);
  if (worldOk) args.push('--add-dir', WORLD);

  const flags = followUp ? 'a' : 'w';
  const file = createWriteStream(path.join(dir, 'build.log'), { flags });
  const raw = createWriteStream(path.join(dir, 'build.jsonl'), { flags });
  const state = { log: [], listeners: new Set(), done: false, child: null };
  let lineStart = true;
  const stamp = t => t.split(/(?<=\n)/).map(part => { const s = lineStart && part.trim() ? `[${clock()}] ${part}` : part; lineStart = part.endsWith('\n'); return s; }).join('');
  const out = t => { if (!t) return; t = stamp(t); state.log.push(t); file.write(t); for (const r of state.listeners) r.write(t); };
  const started = Date.now();
  const phase = followUp ? followUp.phase || 'final' : job.config && job.config.mockups && job.config.mockStop ? 'preview' : 'build';
  jobs.set(name, state);
  out(`${followUp ? '\n' : ''}[bridge] folder: ${dir}\n[bridge] ${worldOk ? 'can read: ' + WORLD : 'no world folder found at ' + WORLD}\n[bridge] claude ${args.slice(2).join(' ')}\n${followUp ? '[bridge] ' + instruction + '\n' : ''}\n`);

  const child = state.child = run(args, { cwd: dir });
  let buf = '';
  child.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      raw.write(line + '\n');
      let ev = null;
      try { ev = JSON.parse(line); } catch { out(line + '\n'); continue; }
      // Remember the session so a follow-up can resume it.
      if (ev.type === 'system' && ev.subtype === 'init' && ev.session_id) writeFile(path.join(dir, 'session.txt'), String(ev.session_id)).catch(() => {});
      out(fmt(ev, state));
    }
  });
  child.stderr.on('data', d => out(String(d)));
  child.stdin.on('error', () => {});
  child.stdin.end(stdinText);
  const finish = msg => {
    if (state.done) return;
    if (buf.trim()) { try { out(fmt(JSON.parse(buf), state)); } catch { out(buf + '\n'); } }
    out(msg);
    // Total time for this run, and for the preview and final runs together.
    const ms = Date.now() - started;
    const label = { preview: 'Preview (mockups) run', final: 'Final render run', rounds: 'More critic rounds run', build: 'Build' }[phase];
    out(`[bridge] ${label} took ${duration(ms)}\n`);
    let times = {};
    try { times = JSON.parse(readFileSync(path.join(dir, 'timing.json'), 'utf8')); } catch {}
    if (phase === 'preview' || phase === 'build') times = {}; // a new build starts the timings over
    times[phase] = phase === 'rounds' ? (times.rounds || 0) + ms : ms; // more critic rounds add up across runs
    try { writeFileSync(path.join(dir, 'timing.json'), JSON.stringify(times, null, 2)); } catch {}
    if (phase === 'final' && times.preview) out(`[bridge] Total: preview ${duration(times.preview)} + final ${duration(ms)} = ${duration(times.preview + ms)}\n`);
    state.done = true;
    for (const r of state.listeners) r.end();
    state.listeners.clear(); file.end(); raw.end();
  };
  child.on('error', e => finish('\n[bridge] could not start Claude Code: ' + e.message + '\n'));
  child.on('close', (code, signal) => finish(signal || code === null ? '\n[bridge] Build stopped.\n' : '\n[bridge] Claude Code finished with code ' + code + '\n'));
  return state;
}
function follow(res, state, name) {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Build-Path': '/builds/' + name + '/' });
  res.write(state.log.join(''));
  if (state.done) return res.end();
  state.listeners.add(res);
  res.on('close', () => state.listeners.delete(res)); // closing the page no longer stops the build
}
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_BODY) return null; chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
// Log times: each line starts with the local clock time, and every run ends with how long it took.
const clock = () => new Date().toTimeString().slice(0, 8);
function duration(ms) {
  const t = Math.round(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = t % 60;
  return h ? `${h} h ${m} min` : m ? `${m} min ${sec} s` : `${sec} s`;
}
const folderName = s => String(s || 'scene').replace(/[^a-z0-9_-]/gi, '-').slice(0, 60) || 'scene';

http.createServer(async (req, res) => {
  try {
    // Refuse any Host that is not local, which blocks DNS-rebinding pages from reading this server.
    if (!LOCAL.test(req.headers.host || '')) return send(res, 403, { error: 'host not allowed' });
    const url = new URL(req.url, 'http://localhost:' + PORT);
    const p = decodeURIComponent(url.pathname);
    // Local pages (localhost, *.localhost, any port) may also read build files such as mockups/mockups.json.
    if (req.headers.origin && originOk(req.headers.origin) && p.startsWith('/builds/')) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
    }

    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      return send(res, 200, await readFile(path.join(HERE, 'index.html')), TYPES['.html']);
    }
    // The shared scripts builds load by a root path, such as /project/goals/world/scene-nav.js (the prompt's Controls)
    if (req.method === 'GET' && p.startsWith('/project/goals/world/')) {
      const f = path.resolve(WORLD, '.' + p.slice('/project/goals/world'.length));
      if (!f.startsWith(WORLD + path.sep)) return send(res, 403, { error: 'forbidden' });
      try { return send(res, 200, await readFile(f), TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream'); }
      catch { return send(res, 404, { error: 'not found' }); }
    }
    if (req.method === 'GET' && p.startsWith('/builds/')) {
      const file = path.resolve(OUT, '.' + p.slice('/builds'.length));
      if (!file.startsWith(OUT + path.sep)) return send(res, 403, { error: 'forbidden' });
      const f = p.endsWith('/') ? path.join(file, 'index.html') : file;
      try { return send(res, 200, await readFile(f), TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream'); }
      catch { return send(res, 404, { error: 'not found' }); }
    }
    if (p.startsWith('/api/')) {
      // Pages on local names may call the API. Others are refused, and the custom header forces a CORS preflight.
      const origin = req.headers.origin;
      if (origin && !originOk(origin)) return send(res, 403, { error: 'origin not allowed' });
      if (origin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Expose-Headers', 'X-Build-Path');
      }
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Scene-Builder');
        res.setHeader('Access-Control-Max-Age', '600');
        if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true');
        res.writeHead(204); return res.end();
      }
      if (req.headers['x-scene-builder'] !== '1') return send(res, 403, { error: 'missing header' });
    }
    if (req.method === 'GET' && p === '/api/health') {
      let out = '';
      const c = run(['--version'], {});
      const reply = v => { if (!res.headersSent) send(res, 200, { ok: true, claude: v, out: OUT, world: existsSync(WORLD) ? WORLD : null, running: [...jobs].filter(([, j]) => !j.done).map(([n]) => n) }); };
      c.stdout.on('data', d => (out += d));
      c.on('error', () => reply(null));
      c.on('close', code => reply(code === 0 ? out.trim() : null));
      return;
    }
    if (req.method === 'GET' && p === '/api/attach') {
      const name = folderName(url.searchParams.get('folder'));
      const state = jobs.get(name);
      if (state) return follow(res, state, name);
      try { return send(res, 200, await readFile(path.join(OUT, name, 'build.log')), TYPES['.log']); }
      catch { return send(res, 404, { error: 'no build log' }); }
    }
    if (req.method === 'POST' && p === '/api/stop') {
      const body = await readBody(req);
      let name = '';
      try { name = folderName(JSON.parse(body || '{}').folder); } catch { return send(res, 400, { error: 'bad json' }); }
      const state = jobs.get(name);
      if (!state || state.done) return send(res, 404, { error: 'nothing running in ' + name });
      stopJob(state);
      return send(res, 200, { ok: true, stopping: name });
    }
    if (req.method === 'POST' && p === '/api/continue') {
      // Resumes the build's Claude Code session: either the viewer picked mockups and the full render is built from them, or the full render gets more critic rounds.
      const body = await readBody(req);
      if (body === null) return send(res, 413, { error: 'too large (10 MB limit)' });
      let job;
      try { job = JSON.parse(body); } catch { return send(res, 400, { error: 'bad json' }); }
      const name = folderName(job.folder), dir = path.join(OUT, name);
      if (!existsSync(path.join(dir, 'prompt.md'))) return send(res, 404, { error: 'no build in ' + name });
      if (jobs.get(name) && !jobs.get(name).done) return send(res, 409, { error: 'a build is already running in ' + name });
      let note = String(job.note || '').slice(0, 4000).split(/[\r\n]+/).map(x => x.trim()).filter(Boolean).reduce((a, x) => !a ? x : a + (/[.!?;:]$/.test(a) ? ' ' : '; ') + x, ''); // lines that already end a sentence join with a space
      if (note && !/[.!?]$/.test(note)) note += '.';
      let session = '';
      try { session = (await readFile(path.join(dir, 'session.txt'), 'utf8')).trim(); } catch {}
      if (!/^[\w-]{8,80}$/.test(session)) session = '';
      // More critic rounds on a finished full render: { folder, moreRounds: 1-8, note }.
      const more = Math.round(Number(job.moreRounds) || 0);
      if (more) {
        if (more < 1 || more > 8) return send(res, 400, { error: 'moreRounds must be 1 to 8' });
        if (!existsSync(path.join(dir, 'index.html'))) return send(res, 404, { error: 'no full render in ' + name + ' yet' });
        let next = 1;
        try { for (const d of await readdir(path.join(dir, 'report'))) { const m = /^round(\d+)$/.exec(d); if (m) next = Math.max(next, +m[1] + 1); } } catch {}
        const last = next + more - 1;
        const instruction = `The full render is done, and its critic reviews are in the report folder (critic-round*.md and critic-final.md). Run ${more} more visual critic round${more > 1 ? 's' : ''} to add realism, the way prompt.md describes: each round renders the poses and the fly-through strip, a fresh critic subagent reviews ONLY those images, and you make one pass of fixes from its review. Start by fixing what report/critic-final.md left open. Number the new rounds ${more > 1 ? `${next} to ${last}` : next}: save each round's images in report/round<N> and its review as report/critic-round<N>.md. After the last round, refresh report/final, report/critic-final.md and the performance, memory, controls and size checks.${note ? ' Also make these changes: ' + note : ''} Follow prompt.md for everything else.`;
        await writeFile(path.join(dir, `prompt-rounds-${next}-${last}.md`), `# More critic rounds (${next} to ${last})\n\n${instruction}\n` + (note ? '\n## Described changes\n\n' + String(job.note).slice(0, 4000).trim() + '\n' : ''));
        return follow(res, startJob(name, dir, '', job, { instruction, session, phase: 'rounds' }), name);
      }
      const ids = (Array.isArray(job.selected) ? job.selected : []).map(String).filter(s => /^[\w-]{1,20}$/.test(s)).slice(0, 12);
      if (!ids.length) return send(res, 400, { error: 'pick at least one mockup' });
      const instruction = `The mockups are reviewed. Build the full version now from mockup ${ids[0]}` +
        (ids.length > 1 ? `, keeping its layout, and bring in what mockups ${ids.slice(1).join(', ')} explore (see mockups/mockups.json)` : '') +
        `.${note ? ' Also make these changes and additions from the review: ' + note : ''} Follow prompt.md for everything else.`;
      await writeFile(path.join(dir, 'prompt-final.md'), '# Final render instruction\n\n' + instruction + '\n\nSelected mockups, in order: ' + ids.join(', ') + '\n' + (note ? '\n## Described changes\n\n' + String(job.note).slice(0, 4000).trim() + '\n' : ''));
      return follow(res, startJob(name, dir, '', job, { instruction, session }), name);
    }
    if (req.method === 'POST' && p === '/api/build') {
      const body = await readBody(req);
      if (body === null) return send(res, 413, { error: 'too large (10 MB limit)' });
      let job;
      try { job = JSON.parse(body); } catch { return send(res, 400, { error: 'bad json' }); }
      const name = folderName(job.folder);
      if (jobs.get(name) && !jobs.get(name).done) return send(res, 409, { error: 'a build is already running in ' + name });
      const dir = path.join(OUT, name);
      // Never write into a folder that exists for another reason (only empty folders or earlier builds).
      if (existsSync(dir) && (await stat(dir)).isDirectory() && !existsSync(path.join(dir, 'prompt.md'))) {
        if ((await readdir(dir)).length) return send(res, 409, { error: name + ' already exists and is not a build folder. Choose another folder name.' });
      }
      await mkdir(dir, { recursive: true });
      const prompt = String(job.prompt || '');
      await writeFile(path.join(dir, 'prompt.md'), prompt);
      await writeFile(path.join(dir, 'config.json'), JSON.stringify(job.config || {}, null, 2));
      return follow(res, startJob(name, dir, prompt, job), name);
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    if (!res.headersSent) send(res, 500, { error: String(e && e.message || e) });
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log('DreamStudio bridge: http://localhost:' + PORT);
  console.log('Builds go to:   ' + OUT);
  console.log('Scenes to read: ' + (existsSync(WORLD) ? WORLD : WORLD + ' (not found)'));
});
