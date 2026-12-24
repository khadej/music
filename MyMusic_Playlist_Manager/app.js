
const $ = (id) => document.getElementById(id);

let toastTimer;
let selectedAudio = null;
let nextId = 1001;
let currentSong = null;

const player = $('audioPlayer');

function notify(message, error = false) {
    const t = $('toast');
    t.textContent = message;
    t.className = 'toast show' + (error ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        t.className = 'toast';
    }, 3000);
}

function fmt(seconds) {
    const total = Math.max(0, Number(seconds) || 0);
    const m = Math.floor(total / 60);
    const s = Math.floor(total % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));
}

// API helper
async function api(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json();

    if (!response.ok || data.ok === false) {
        throw new Error(data.message || 'Something went wrong.');
    }

    return data;
}

// Get playlist from C++ backend
async function getState() {
    return await api('/api/state');
}

// Refresh playlist interface
async function refresh() {
    try {
        const data = await getState();

        const songs = data.songs || [];
        const history = data.history || [];

        $('songCount').textContent = data.count ?? songs.length;
        $('queueCount').textContent = songs.length;

        $('totalDuration').textContent = fmt(
            data.totalDuration ??
            songs.reduce((sum, song) => sum + Number(song.duration || 0), 0)
        );

        $('historyCount').innerHTML =
            `${history.length}<span class="muted-count"> / 5</span>`;

        $('playlistFoot').textContent =
            `${songs.length} song${songs.length === 1 ? '' : 's'} in queue`;

        if (songs.length) {
            nextId = Math.max(
                1001,
                ...songs.map(song => Number(song.id) + 1)
            );
        } else {
            nextId = 1001;
        }

        $('playlistRows').innerHTML = songs.length
            ? songs.map((song, i) => `
                <div class="song-row">
                    <span class="song-id">
                        ${String(i + 1).padStart(2, '0')}
                        <span style="color:#c3bfca">·</span>
                        ${song.id}
                    </span>

                    <span class="song-name" title="${esc(song.title)}">
                        ${esc(song.title)}
                    </span>

                    <span class="song-artist" title="${esc(song.artist)}">
                        ${esc(song.artist)}
                    </span>

                    <span class="song-duration">
                        ${fmt(song.duration)}
                    </span>

                    <span>
                        <button class="delete-btn"
                            data-delete="${song.id}"
                            title="Delete song">✕</button>
                    </span>
                </div>
            `).join('')
            : `
                <div class="empty-state">
                    <div class="empty-disc">♫</div>
                    <b>Your playlist is waiting</b>
                    <span>Add your first song to get started.</span>
                </div>
            `;

        $('historyRows').innerHTML = history.length
            ? history.slice().reverse().map((song, i) => `
                <div class="history-item">
                    <span class="history-num">${i + 1}</span>

                    <div class="history-meta">
                        <b>${esc(song.title)}</b>
                        <small>${esc(song.artist)}</small>
                    </div>

                    <span class="history-id">#${song.id}</span>
                </div>
            `).join('')
            : `
                <div class="history-empty">
                    Your recently played songs will show up here.
                </div>
            `;

    } catch (error) {
        console.error(error);
        notify('Could not load playlist: ' + error.message, true);
    }
}

// Select audio file
$('audioFile').addEventListener('change', e => {
    const file = e.target.files[0];

    selectedAudio = file || null;

    if (!file) {
        $('selectedFile').textContent =
            'No audio file selected — you can still add a song manually.';
        return;
    }

    if (file.size > 18 * 1024 * 1024) {
        notify('Audio file must be smaller than 18 MB.', true);
        e.target.value = '';
        selectedAudio = null;
        return;
    }

    $('selectedFile').textContent = `Selected: ${file.name}`;

    const title = file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();

    if (!$('songTitle').value.trim()) {
        $('songTitle').value = title;
    }

    if (!$('artist').value.trim()) {
        $('artist').value = 'Unknown Artist';
    }

    if (!$('songId').value) {
        $('songId').value = nextId;
    }

    const tempUrl = URL.createObjectURL(file);
    const probe = new Audio();

    probe.preload = 'metadata';
    probe.src = tempUrl;

    probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
            $('duration').value = Math.round(probe.duration);
        }

        URL.revokeObjectURL(tempUrl);
    };

    probe.onerror = () => URL.revokeObjectURL(tempUrl);
});

// Convert selected audio file to Base64
function readAudioFile(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(
            new Error('Could not read audio file.')
        );

        reader.readAsDataURL(file);
    });
}

// Add song to backend
$('songForm').addEventListener('submit', async e => {
    e.preventDefault();

    const id = Number($('songId').value);
    const title = $('songTitle').value.trim();
    const artist = $('artist').value.trim() || 'Unknown Artist';
    const duration = Number($('duration').value);

    const positionInput = document.querySelector(
        'input[name="position"]:checked'
    );

    const position = positionInput ? positionInput.value : 'end';

    if (!id || id <= 0 || !duration || duration <= 0) {
        return notify('Invalid song ID or duration!', true);
    }

    if (!title) {
        return notify('Song title is required!', true);
    }

    try {
        const state = await getState();

        if ((state.songs || []).some(song => Number(song.id) === id)) {
            return notify('Duplicate song ID!', true);
        }

        const data = {
            id,
            title,
            artist,
            duration,
            position
        };

        // Send actual audio file to Node.js
        if (selectedAudio) {
            data.fileName = selectedAudio.name;
            data.fileData = await readAudioFile(selectedAudio);
        }

        const result = await api('/api/add', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });

        notify(result.message || 'Song added successfully!');

        $('songForm').reset();
        selectedAudio = null;

        $('selectedFile').textContent =
            'No audio file selected — you can still add a song manually.';

        await refresh();

    } catch (error) {
        console.error(error);
        notify(error.message, true);
    }
});

// Delete song from C++ linked list
$('playlistRows').addEventListener('click', async e => {
    const button = e.target.closest('[data-delete]');

    if (!button) return;

    const id = Number(button.dataset.delete);

    try {
        const result = await api('/api/delete', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ id })
        });

        notify(result.message || 'Song deleted successfully!');
        await refresh();

    } catch (error) {
        notify(error.message, true);
    }
});

// Build audio URL from backend file path
function getAudioUrl(file) {
    if (!file) return '';

    return '/' + file.split('/')
        .map(part => encodeURIComponent(part))
        .join('/');
}

// Play next song
$('playBtn').addEventListener('click', async () => {
    try {
        const result = await api('/api/play', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({})
        });

        const song = result.song;

        if (!song) {
            throw new Error('The server did not return the song.');
        }

        currentSong = song;

        $('nowTitle').textContent = song.title;
        $('nowArtist').textContent = song.artist;
        $('nowDuration').textContent = fmt(song.duration);

        const audioUrl = getAudioUrl(song.file);

        if (!audioUrl) {
            player.pause();
            player.removeAttribute('src');
            player.classList.remove('visible');

            notify('This song has no audio file attached.', true);
        } else {
            player.src = audioUrl;
            player.classList.add('visible');

            try {
                await player.play();
                notify(`Now playing: ${song.title}`);
            } catch (error) {
                console.error(error);
                notify('Could not play audio. Check the audio file.', true);
            }
        }

        await refresh();

    } catch (error) {
        console.error(error);
        notify(error.message, true);
    }
});

// Update duration if browser detects a different duration
player.addEventListener('loadedmetadata', async () => {
    if (!currentSong || !Number.isFinite(player.duration)) return;

    const actualDuration = Math.round(player.duration);

    if (actualDuration > 0 &&
        actualDuration !== Number(currentSong.duration)) {

        try {
            await api('/api/duration', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    id: currentSong.id,
                    duration: actualDuration
                })
            });

            currentSong.duration = actualDuration;
            $('nowDuration').textContent = fmt(actualDuration);

            await refresh();

        } catch (error) {
            console.error('Duration update failed:', error);
        }
    }
});

player.addEventListener('error', () => {
    notify('Audio file could not be loaded. Check its server path.', true);
});

// Search songs using C++ backend
async function search() {
    const q = $('searchInput').value.trim();
    const resultBox = $('searchResult');

    if (!q) {
        resultBox.textContent =
            'Type a song ID, title or artist to search.';
        resultBox.classList.add('show');
        return;
    }

    try {
        const result = await api(
            '/api/search?q=' + encodeURIComponent(q)
        );

        const song = result.song;

        resultBox.innerHTML = song
            ? `<b>Found in playlist:</b> ${esc(song.title)}
               — ${esc(song.artist)}
               <span>#${song.id}</span>`
            : 'Song found!';

        resultBox.classList.add('show');
        notify(`Found: ${song ? song.title : q}`);

    } catch (error) {
        resultBox.textContent = error.message;
        resultBox.classList.add('show');
        notify(error.message, true);
    }
}

$('searchBtn').addEventListener('click', search);

$('searchInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') search();
});

// Clear search
$('clearSearch').addEventListener('click', () => {
    $('searchInput').value = '';
    $('searchResult').textContent = '';
    $('searchResult').classList.remove('show');
    refresh();
});

// Load playlist when page opens
refresh();

