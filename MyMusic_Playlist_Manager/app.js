const STORAGE_KEY = 'mymusic_demo_state_v1';
const $ = (id) => document.getElementById(id);

let toastTimer;
let selectedAudio = null;
let nextId = 1001;

function defaultState() {
  return {
    songs: [
      { id: 101, title: 'Midnight Echoes', artist: 'Nova', duration: 195 },
      { id: 102, title: 'Cairo Sunset', artist: 'Lina', duration: 224 }
    ],
    history: []
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const init = defaultState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw);
    return {
      songs: Array.isArray(parsed.songs) ? parsed.songs : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 5) : []
    };
  } catch {
    return defaultState();
  }
}

function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    songs: state.songs,
    history: state.history.slice(0, 5)
  }));
}

function notify(message, error = false) {
  const t = $('toast');
  t.textContent = message;
  t.className = 'toast show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 3000);
}

function fmt(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function esc(v) {
  return String(v).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function refresh() {
  const { songs, history } = loadState();
  $('songCount').textContent = songs.length;
  $('queueCount').textContent = songs.length;
  $('totalDuration').textContent = fmt(songs.reduce((a, s) => a + Number(s.duration || 0), 0));
  $('historyCount').innerHTML = `${history.length}<span class="muted-count"> / 5</span>`;
  $('playlistFoot').textContent = `${songs.length} song${songs.length === 1 ? '' : 's'} in queue`;
  if (songs.length) nextId = Math.max(1001, ...songs.map(s => Number(s.id) + 1));

  $('playlistRows').innerHTML = songs.length
    ? songs.map((s, i) =>
        `<div class="song-row"><span class="song-id">${String(i + 1).padStart(2, '0')} <span style="color:#c3bfca">·</span> ${s.id}</span><span class="song-name" title="${esc(s.title)}">${esc(s.title)}</span><span class="song-artist" title="${esc(s.artist)}">${esc(s.artist)}</span><span class="song-duration">${fmt(s.duration)}</span><span><button class="delete-btn" data-delete="${s.id}" title="Delete song">✕</button></span></div>`
      ).join('')
    : `<div class="empty-state"><div class="empty-disc">♫</div><b>Your playlist is waiting</b><span>Add your first song to get started.</span></div>`;

  $('historyRows').innerHTML = history.length
    ? history.map((s, i) =>
        `<div class="history-item"><span class="history-num">${i + 1}</span><div class="history-meta"><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></div><span class="history-id">#${s.id}</span></div>`
      ).join('')
    : `<div class="history-empty">Your recently played songs will show up here.</div>`;
}

$('audioFile').addEventListener('change', e => {
  const file = e.target.files[0];
  selectedAudio = null;
  if (!file) {
    $('selectedFile').textContent = 'No audio file selected — you can still add a song manually.';
    return;
  }
  selectedAudio = file;
  $('selectedFile').textContent = `Selected: ${file.name}`;
  const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!$('songTitle').value.trim()) $('songTitle').value = title;
  if (!$('artist').value.trim()) $('artist').value = 'Unknown Artist';
  if (!$('songId').value) $('songId').value = nextId++;

  const tempUrl = URL.createObjectURL(file);
  const probe = new Audio();
  probe.preload = 'metadata';
  probe.src = tempUrl;
  probe.onloadedmetadata = () => {
    if (Number.isFinite(probe.duration) && probe.duration > 0) $('duration').value = Math.round(probe.duration);
    URL.revokeObjectURL(tempUrl);
  };
  probe.onerror = () => URL.revokeObjectURL(tempUrl);
});

$('songForm').addEventListener('submit', e => {
  e.preventDefault();
  const state = loadState();
  const id = Number($('songId').value);
  const title = $('songTitle').value.trim();
  const artist = $('artist').value.trim() || 'Unknown Artist';
  const duration = Number($('duration').value);
  const position = document.querySelector('input[name="position"]:checked').value;

  if (!id || id <= 0 || !duration || duration <= 0) return notify('Invalid song ID or duration!', true);
  if (!title) return notify('Title and artist are required!', true);
  if (state.songs.some(s => Number(s.id) === id)) return notify('Duplicate song ID!', true);

  const song = { id, title, artist, duration };
  if (position === 'front') state.songs.unshift(song);
  else state.songs.push(song);

  saveState(state);
  notify('Song added successfully!');
  $('songForm').reset();
  selectedAudio = null;
  $('selectedFile').textContent = 'No audio file selected — you can still add a song manually.';
  refresh();
});

$('playlistRows').addEventListener('click', e => {
  const b = e.target.closest('[data-delete]');
  if (!b) return;
  const state = loadState();
  const id = Number(b.dataset.delete);
  const idx = state.songs.findIndex(s => Number(s.id) === id);
  if (idx === -1) return notify('Song not found!', true);
  state.songs.splice(idx, 1);
  saveState(state);
  notify('Song deleted successfully!');
  refresh();
});

$('playBtn').addEventListener('click', () => {
  const state = loadState();
  if (!state.songs.length) return notify('Playlist is empty!', true);

  const song = state.songs.shift();
  state.history.push(song);
  if (state.history.length > 5) state.history.shift();
  state.songs.push(song);
  saveState(state);

  $('nowTitle').textContent = song.title;
  $('nowArtist').textContent = song.artist;
  $('nowDuration').textContent = fmt(song.duration);

  const player = $('audioPlayer');
  if (selectedAudio) {
    player.src = URL.createObjectURL(selectedAudio);
    player.classList.add('visible');
    player.play().catch(() => {});
  } else {
    player.pause();
    player.removeAttribute('src');
    player.classList.remove('visible');
  }
  notify(`Now playing: ${song.title}`);
  refresh();
});

function search() {
  const q = $('searchInput').value.trim().replace(/^#/, '').toLowerCase();
  const resultBox = $('searchResult');
  if (!q) {
    resultBox.textContent = 'Type a song ID, title or artist to search.';
    resultBox.classList.add('show');
    return;
  }
  const { songs } = loadState();
  const song = songs.find(s =>
    String(s.id) === q ||
    String(s.title).toLowerCase() === q ||
    String(s.artist).toLowerCase() === q
  );
  if (!song) {
    resultBox.textContent = 'Song not found!';
    resultBox.classList.add('show');
    return notify('Song not found!', true);
  }
  resultBox.innerHTML = `<b>Found in playlist:</b> ${esc(song.title)} — ${esc(song.artist)} <span>#${song.id}</span>`;
  resultBox.classList.add('show');
  notify(`Found: ${song.title}`);
}

$('searchBtn').addEventListener('click', search);
$('searchInput').addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
$('clearSearch').addEventListener('click', () => {
  $('searchInput').value = '';
  $('searchResult').textContent = '';
  $('searchResult').classList.remove('show');
  refresh();
});

refresh();