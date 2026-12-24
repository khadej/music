
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// Project settings
const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;

const MUSIC_DIR = path.join(ROOT, 'assets', 'music');
const enginePath = path.join(ROOT, 'playlist_engine');

const AUDIO_EXTS = new Set([
    '.mp3',
    '.wav',
    '.ogg',
    '.m4a',
    '.aac',
    '.flac',
    '.webm'
]);

// File types
const mime = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.aac': 'audio/aac',
    '.flac': 'audio/flac',
    '.webm': 'audio/webm'
};

// Create music folder if it does not exist
fs.mkdirSync(MUSIC_DIR, { recursive: true });

// Check C++ engine
if (!fs.existsSync(enginePath)) {
    console.error('C++ engine not found.');
    process.exit(1);
}

// Start C++ program
const cpp = spawn(enginePath, [], {
    stdio: ['pipe', 'pipe', 'inherit']
});

let buffer = '';
const pending = [];

// Receive results from C++
cpp.stdout.on('data', chunk => {
    buffer += chunk.toString();

    let newline;

    while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).trim();

        buffer = buffer.slice(newline + 1);

        const job = pending.shift();

        if (job) {
            clearTimeout(job.timer);

            try {
                job.resolve(JSON.parse(line));
            } catch (error) {
                job.reject(error);
            }
        }
    }
});

// Handle C++ errors
cpp.on('error', error => {
    console.error('Could not start C++ engine:', error);
});

cpp.on('exit', code => {
    while (pending.length) {
        const job = pending.shift();

        clearTimeout(job.timer);

        job.reject(
            new Error(`C++ engine stopped (code ${code}). Restart the server.`)
        );
    }
});

// Send commands to C++
function engine(command) {
    return new Promise((resolve, reject) => {
        const job = {
            resolve,
            reject,
            timer: null
        };

        job.timer = setTimeout(() => {
            const index = pending.indexOf(job);

            if (index !== -1) {
                pending.splice(index, 1);
            }

            reject(new Error('C++ engine timeout'));
        }, 5000);

        pending.push(job);

        cpp.stdin.write(command + '\n', error => {
            if (error) {
                const index = pending.indexOf(job);

                if (index !== -1) {
                    pending.splice(index, 1);
                }

                clearTimeout(job.timer);
                reject(error);
            }
        });
    });
}

// Send JSON response
function send(res, status, data) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8'
    });

    res.end(JSON.stringify(data));
}

// Read request body
function readBody(req, limit = 25 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        let chunks = [];
        let size = 0;

        req.on('data', chunk => {
            size += chunk.length;

            if (size > limit) {
                reject(
                    new Error('File is too large. Maximum upload size is 18 MB.')
                );

                req.destroy();
            } else {
                chunks.push(chunk);
            }
        });

        req.on('end', () => {
            try {
                const body = Buffer.concat(chunks).toString('utf8');

                resolve(JSON.parse(body || '{}'));
            } catch (error) {
                reject(error);
            }
        });

        req.on('error', reject);
    });
}

// Clean text fields
function cleanField(value) {
    return String(value || '')
        .replace(/[\t\r\n]/g, ' ')
        .trim();
}

// Get song title from filename
function safeTitle(filename) {
    return path.basename(filename, path.extname(filename))
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || 'Untitled song';
}

// Load existing music files
async function loadMusicFolder() {
    const files = fs.readdirSync(MUSIC_DIR)
        .filter(name =>
            AUDIO_EXTS.has(path.extname(name).toLowerCase())
        )
        .sort((a, b) => a.localeCompare(b));

    let id = 1001;

    for (const name of files) {
        const title = cleanField(safeTitle(name));

        const result = await engine([
            'ADD',
            id,
            180,
            'end',
            title,
            'Unknown Artist',
            `assets/music/${name}`
        ].join('\t'));

        if (!result.ok) {
            console.error(`Could not load ${name}: ${result.message}`);
        } else {
            console.log(`Loaded: ${name} (ID ${id})`);
        }

        id++;
    }

    if (!files.length) {
        console.log('No audio files found in assets/music.');
    }
}

// Main server
const server = http.createServer(async (req, res) => {
    const url = new URL(
        req.url,
        `http://${req.headers.host || 'localhost'}`
    );

    try {

        // Get playlist state
        if (
            req.method === 'GET' &&
            url.pathname === '/api/state'
        ) {
            return send(res, 200, await engine('STATE'));
        }

        // Search songs
        if (
            req.method === 'GET' &&
            url.pathname === '/api/search'
        ) {
            const query = cleanField(url.searchParams.get('q'));

            const result = await engine('SEARCH\t' + query);

            return send(
                res,
                result.ok ? 200 : 404,
                result
            );
        }

        // Add a song
        if (
            req.method === 'POST' &&
            url.pathname === '/api/add'
        ) {
            const data = await readBody(req);

            const title = cleanField(data.title);
            const artist = cleanField(data.artist) || 'Unknown Artist';

            let savedName = '';

            // Save uploaded audio file
            if (data.fileData) {
                const original = path.basename(
                    String(data.fileName || 'song.mp3')
                );

                const ext = path.extname(original).toLowerCase();

                if (!AUDIO_EXTS.has(ext)) {
                    return send(res, 400, {
                        ok: false,
                        message: 'Unsupported audio format.'
                    });
                }

                const raw = String(data.fileData).replace(
                    /^data:audio\/[a-zA-Z0-9.+-]+;base64,/,
                    ''
                );

                const bytes = Buffer.from(raw, 'base64');

                if (
                    !bytes.length ||
                    bytes.length > 18 * 1024 * 1024
                ) {
                    return send(res, 400, {
                        ok: false,
                        message: 'Audio file is empty or larger than 18 MB.'
                    });
                }

                savedName =
                    `upload_${Date.now()}_${Math.floor(Math.random() * 100000)}${ext}`;

                fs.writeFileSync(
                    path.join(MUSIC_DIR, savedName),
                    bytes
                );
            }

            const command = [
                'ADD',
                Number(data.id),
                Number(data.duration),
                data.position === 'front' ? 'front' : 'end',
                title,
                artist,
                savedName ? `assets/music/${savedName}` : ''
            ].join('\t');

            const result = await engine(command);

            // Remove uploaded file if adding failed
            if (!result.ok && savedName) {
                fs.unlinkSync(path.join(MUSIC_DIR, savedName));
            }

            return send(
                res,
                result.ok ? 200 : 400,
                result
            );
        }

        // Update song duration
        if (
            req.method === 'POST' &&
            url.pathname === '/api/duration'
        ) {
            const data = await readBody(req);

            const result = await engine(
                `DURATION\t${Number(data.id)}\t${Number(data.duration)}`
            );

            return send(
                res,
                result.ok ? 200 : 400,
                result
            );
        }

        // Delete or play song
        if (
            req.method === 'POST' &&
            url.pathname.startsWith('/api/')
        ) {
            const data = await readBody(req);

            let command;

            if (url.pathname === '/api/delete') {
                command = 'DELETE\t' + Number(data.id);
            }

            else if (url.pathname === '/api/play') {
                command = 'PLAY';
            }

            else {
                return send(res, 404, {
                    ok: false,
                    message: 'Endpoint not found.'
                });
            }

            const result = await engine(command);

            return send(
                res,
                result.ok ? 200 : 400,
                result
            );
        }

        // Serve frontend files
        let requested;

        if (url.pathname === '/') {
            requested = path.join(ROOT, 'index.html');
        }

        else if (url.pathname.startsWith('/assets/music/')) {
            const name = path.basename(
                decodeURIComponent(url.pathname)
            );

            requested = path.join(MUSIC_DIR, name);
        }

        else {
            requested = path.join(
                ROOT,
                path.basename(url.pathname)
            );
        }

        // Check requested file
        if (
            !requested.startsWith(ROOT + path.sep) &&
            requested !== ROOT
        ) {
            return send(res, 404, {
                ok: false,
                message: 'Not found.'
            });
        }

        if (
            !fs.existsSync(requested) ||
            !fs.statSync(requested).isFile()
        ) {
            return send(res, 404, {
                ok: false,
                message: 'Not found.'
            });
        }

        // Send file
        res.writeHead(200, {
            'Content-Type':
                mime[path.extname(requested).toLowerCase()] ||
                'application/octet-stream'
        });

        fs.createReadStream(requested).pipe(res);

    } catch (error) {
        console.error(error);

        if (!res.headersSent) {
            send(res, 500, {
                ok: false,
                message: error.message
            });
        }
    }
});

// Start server after loading music
loadMusicFolder()
    .then(() => {
        server.listen(PORT, '0.0.0.0', () => {
            console.log(`MyMusic is ready on port ${PORT}`);
        });
    })
    .catch(error => {
        console.error('Could not initialize playlist:', error);

        cpp.kill();

        process.exit(1);
    });

// Stop processes safely
function shutdown() {
    console.log('Shutting down MyMusic...');

    cpp.kill();

    server.close(() => {
        process.exit(0);
    });

    setTimeout(() => process.exit(0), 5000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
