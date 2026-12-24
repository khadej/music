const API = '/api';

const $ = (id) => document.getElementById(id);

let toastTimer;

let selectedAudio = null;

let nextId = 1001;

const durationProbes = new Set();


function notify(message, error = false) {
    const t = $('toast'); t.textContent = message;
    t.className = 'toast show' + (error ? ' error' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = 'toast', 3000)
}

function fmt(seconds) {
    const m = Math.floor(seconds / 60), s = seconds % 60; return `${m}:${String(s).padStart(2, '0')}`
}
async function request(path, options = {}) { 
    const res = await fetch(API + path, { ...options, headers: { ...(options.headers || {}), ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) } });
     const data = await res.json(); if (!res.ok || !data.ok) throw new Error(data.message || 'Something went wrong'); return data }

function esc(v) { 
    return String(v).replace(/[&<>"']/g, c => ({
         '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
          [c])) }
async function refresh() {
    try {
        const data = await request('/state'); const songs = data.songs, history = data.history;
        $('songCount').textContent = songs.length; $('queueCount').textContent = songs.length;
        $('totalDuration').textContent = fmt(data.totalDuration ?? songs.reduce((a, s) => a + s.duration, 0));
        $('historyCount').innerHTML = `${history.length}<span class="muted-count"> / 5</span>`;
        $('playlistFoot').textContent = `${songs.length} song${songs.length === 1 ? '' : 's'} in queue`;
        if (songs.length) nextId = Math.max(1001, ...songs.map(s => Number(s.id) + 1));
        // Read real audio duration from the browser for files already in assets/music.
        songs.forEach(song => {
            if (!song.file || durationProbes.has(song.id)) return;
            durationProbes.add(song.id);
            const probe = new Audio(); probe.preload = 'metadata';
            probe.src = '/' + song.file.split('/').map(encodeURIComponent).join('/');
            probe.onloadedmetadata = async () => {
                const realDuration = Math.round(probe.duration);
                if (Number.isFinite(realDuration) && realDuration > 0 && realDuration !== song.duration) {
                    try { await request('/duration', { method: 'POST', body: JSON.stringify({ id: song.id, duration: realDuration }) }); $('totalDuration').textContent = '…'; await refresh(); } catch (err) { console.warn(err.message) }
                }
                probe.src = '';
            };
            probe.onerror = () => { probe.src = ''; };
        });
        $('playlistRows').innerHTML = songs.length ? songs.map((s, i) => `<div class="song-row"><span class="song-id">${String(i + 1).padStart(2, '0')} <span style="color:#c3bfca">·</span> ${s.id}</span><span class="song-name" title="${esc(s.title)}">${esc(s.title)}</span><span class="song-artist" title="${esc(s.artist)}">${esc(s.artist)}</span><span class="song-duration">${fmt(s.duration)}</span><span><button class="delete-btn" data-delete="${s.id}" title="Delete song">✕</button></span></div>`).join('') : `<div class="empty-state"><div class="empty-disc">♫</div><b>Your playlist is waiting</b><span>Add your first song to get started.</span></div>`;
        $('historyRows').innerHTML = history.length ? history.map((s, i) => `<div class="history-item"><span class="history-num">${i + 1}</span><div class="history-meta"><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></div><span class="history-id">#${s.id}</span></div>`).join('') : `<div class="history-empty">Your recently played songs will show up here.</div>`;
    } catch (e) { notify(e.message, true) }
}
function readAsDataURL(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Could not read this audio file.')); reader.readAsDataURL(file); }); }
$('audioFile').addEventListener('change', async e => {
    const file = e.target.files[0]; selectedAudio = null;
    if (!file) { $('selectedFile').textContent = 'No audio file selected — you can still add a song manually.'; return; }
    if (file.size > 18 * 1024 * 1024) { notify('Choose an audio file smaller than 18 MB.', true); e.target.value = ''; return; }
    selectedAudio = file; $('selectedFile').textContent = `Selected: ${file.name}`;
    const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(); if (!$('songTitle').value.trim()) $('songTitle').value = title;
    if (!$('artist').value.trim()) $('artist').value = 'Unknown Artist';
    if (!$('songId').value) $('songId').value = nextId++;
    const tempUrl = URL.createObjectURL(file); const probe = new Audio(); probe.preload = 'metadata'; probe.src = tempUrl;
    probe.onloadedmetadata = () => { if (Number.isFinite(probe.duration) && probe.duration > 0) $('duration').value = Math.round(probe.duration); URL.revokeObjectURL(tempUrl); };
    probe.onerror = () => URL.revokeObjectURL(tempUrl);
});
$('songForm').addEventListener('submit', async e => {
    e.preventDefault();
    try {
        const body = { id: Number($('songId').value), title: $('songTitle').value.trim(), artist: $('artist').value.trim() || 'Unknown Artist', duration: Number($('duration').value), position: document.querySelector('input[name="position"]:checked').value };
        if (selectedAudio) { body.fileName = selectedAudio.name; body.fileData = await readAsDataURL(selectedAudio); }
        const d = await request('/add', { method: 'POST', body: JSON.stringify(body) });
        notify(d.message); $('songForm').reset(); selectedAudio = null; $('selectedFile').textContent = 'No audio file selected — you can still add a song manually.'; await refresh();
    } catch (e) { notify(e.message, true) }
});
$('playlistRows').addEventListener('click', async e => { const b = e.target.closest('[data-delete]'); if (!b) return; try { const d = await request('/delete', { method: 'POST', body: JSON.stringify({ id: Number(b.dataset.delete) }) }); notify(d.message); await refresh() } catch (e) { notify(e.message, true) } });
$('playBtn').addEventListener('click', async () => {
    try {
        const d = await request('/play', { method: 'POST', body: '{}' }); const song = d.song;
        $('nowTitle').textContent = song.title; $('nowArtist').textContent = song.artist; $('nowDuration').textContent = fmt(song.duration);
        const player = $('audioPlayer');
        if (song.file) { player.src = '/' + song.file.split('/').map(encodeURIComponent).join('/'); player.classList.add('visible'); await player.play().catch(() => notify('Song moved to history. Press play on the audio bar to start it.')); }
        else { player.pause(); player.removeAttribute('src'); player.classList.remove('visible'); notify('This sample track has no audio file. Upload an audio file to hear it.'); }
        await refresh();
    } catch (e) { notify(e.message, true) }
});
async function search() {
    const q = $('searchInput').value.trim(); const resultBox = $('searchResult');
    if (!q) { resultBox.textContent = 'Type a song ID, title or artist to search.'; resultBox.classList.add('show'); return; }
    try {
        const d = await request('/search?q=' + encodeURIComponent(q));
        resultBox.innerHTML = `<b>Found in playlist:</b> ${esc(d.song.title)} — ${esc(d.song.artist)} <span>#${d.song.id}</span>`;
        resultBox.classList.add('show'); notify(`Found: ${d.song.title}`);
    } catch (e) { resultBox.textContent = e.message; resultBox.classList.add('show'); notify(e.message, true); }
}
$('searchBtn').addEventListener('click', search); $('searchInput').addEventListener('keydown', e => { if (e.key === 'Enter') search() }); $('clearSearch').addEventListener('click', () => { $('searchInput').value = ''; $('searchResult').textContent = ''; $('searchResult').classList.remove('show'); refresh() });
refresh();
