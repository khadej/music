const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = __dirname;
const PORT = 3000;
const MUSIC_DIR = path.join(ROOT, 'assets', 'music');
const enginePath = path.join(ROOT, 'playlist_engine');
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.webm']);
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.webm': 'audio/webm'
};
fs.mkdirSync(MUSIC_DIR, { recursive: true });
if (!fs.existsSync(enginePath)) {
  console.error('C++ engine not found. Run: g++ -std=c++17 -O2 playlist_engine.cpp -o playlist_engine');
  process.exit(1);
}
const cpp = spawn(enginePath, [], { stdio: ['pipe', 'pipe', 'inherit'] });
let buffer = '';
const pending = [];
cpp.stdout.on('data', chunk => {
  buffer += chunk.toString();
  let newline;
  while ((newline = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
    const job = pending.shift();
    if (job) { clearTimeout(job.timer); try { job.resolve(JSON.parse(line)); } catch (e) { job.reject(e); } }
  }
});
cpp.on('exit', code => { while (pending.length) { const job = pending.shift(); clearTimeout(job.timer); job.reject(new Error(`C++ engine stopped (code ${code}). Restart the server.`)); } });
function engine(command) {
  return new Promise((resolve, reject) => {
    const job = { resolve, reject, timer: null };
    job.timer = setTimeout(() => { const i = pending.indexOf(job); if (i !== -1) pending.splice(i, 1); reject(new Error('C++ engine timeout')); }, 5000);
    pending.push(job); cpp.stdin.write(command + '\n');
  });
}
function send(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); }
function readBody(req, limit = 25 * 1024 * 1024) { return new Promise((resolve, reject) => { let chunks = [], size = 0; req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('File is too large. Maximum upload size is 18 MB.')); req.destroy(); } else chunks.push(c); }); req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } }); req.on('error', reject); }); }
function cleanField(v) { return String(v || '').replace(/[\t\r\n]/g, ' ').trim(); }
function safeTitle(filename) { return path.basename(filename, path.extname(filename)).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled song'; }

// Load every supported audio file already placed in assets/music when the app starts.
async function loadMusicFolder() {
  const files = fs.readdirSync(MUSIC_DIR).filter(name => AUDIO_EXTS.has(path.extname(name).toLowerCase())).sort((a, b) => a.localeCompare(b));
  let id = 1001;
  for (const name of files) {
    const title = cleanField(safeTitle(name));
    const result = await engine(['ADD', id, 180, 'end', title, 'Unknown Artist', `assets/music/${name}`].join('\t'));
    if (!result.ok) console.error(`Could not load ${name}: ${result.message}`);
    else console.log(`Loaded from assets/music: ${name} (ID ${id})`);
    id++;
  }
  if (!files.length) console.log('No audio files found in assets/music. Add songs from the website or copy files into that folder.');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, await engine('STATE'));
    if (req.method === 'GET' && url.pathname === '/api/search') {
      const q = cleanField(url.searchParams.get('q')); const result = await engine('SEARCH\t' + q); return send(res, result.ok ? 200 : 404, result);
    }
    if (req.method === 'POST' && url.pathname === '/api/add') {
      const data = await readBody(req);
      const title = cleanField(data.title), artist = cleanField(data.artist) || 'Unknown Artist';
      let savedName = '';
      if (data.fileData) {
        const original = path.basename(String(data.fileName || 'song.mp3'));
        const ext = path.extname(original).toLowerCase();
        if (!AUDIO_EXTS.has(ext)) return send(res, 400, { ok: false, message: 'Unsupported audio format. Use MP3, WAV, M4A, OGG, AAC, FLAC or WEBM.' });
        const raw = String(data.fileData).replace(/^data:audio\/[a-zA-Z0-9.+-]+;base64,/, '');
        const bytes = Buffer.from(raw, 'base64');
        if (!bytes.length || bytes.length > 18 * 1024 * 1024) return send(res, 400, { ok: false, message: 'Audio file is empty or larger than 18 MB.' });
        savedName = `upload_${Date.now()}_${Math.floor(Math.random() * 100000)}${ext}`;
        fs.writeFileSync(path.join(MUSIC_DIR, savedName), bytes);
      }
      const command = ['ADD', Number(data.id), Number(data.duration), data.position === 'front' ? 'front' : 'end', title, artist, savedName ? `assets/music/${savedName}` : ''].join('\t');
      const result = await engine(command);
      if (!result.ok && savedName) fs.unlinkSync(path.join(MUSIC_DIR, savedName));
      return send(res, result.ok ? 200 : 400, result);
    }
    if (req.method === 'POST' && url.pathname === '/api/duration') {
      const data = await readBody(req); const result = await engine(`DURATION\t${Number(data.id)}\t${Number(data.duration)}`);
      return send(res, result.ok ? 200 : 400, result);
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const data = await readBody(req); let command;
      if (url.pathname === '/api/delete') command = 'DELETE\t' + Number(data.id);
      else if (url.pathname === '/api/play') command = 'PLAY';
      else return send(res, 404, { ok: false, message: 'Endpoint not found.' });
      const result = await engine(command); return send(res, result.ok ? 200 : 400, result);
    }
    let requested;
    if (url.pathname === '/') requested = path.join(ROOT, 'index.html');
    else if (url.pathname.startsWith('/assets/music/')) {
      const name = path.basename(decodeURIComponent(url.pathname)); requested = path.join(MUSIC_DIR, name);
    } else requested = path.join(ROOT, path.basename(url.pathname));
    if (!requested.startsWith(ROOT) || !fs.existsSync(requested) || !fs.statSync(requested).isFile()) return send(res, 404, { ok: false, message: 'Not found.' });
    res.writeHead(200, { 'Content-Type': mime[path.extname(requested).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(requested).pipe(res);
  } catch (error) { if (!res.headersSent) send(res, 500, { ok: false, message: error.message }); }
});

loadMusicFolder().then(() => server.listen(PORT, () => console.log(`MyMusic is ready: http://localhost:${PORT}`))).catch(error => { console.error('Could not initialize playlist:', error); cpp.kill(); process.exit(1); });
process.on('SIGINT', () => { cpp.kill(); server.close(() => process.exit(0)); });
