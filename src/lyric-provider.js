// Preserve the host's synchronous hook and publish the latest parsed snapshot.
import { parseLyric } from './liblyric/index.ts';
import { cyrb53 } from './utils.js';

function snapshot(raw, songID) {
	const lyrics = typeof raw === 'string' ? { lrc: { lyric: raw }, source: { name: '本地' } } : raw;
	return {
		id: songID,
		original: (lyrics.lrc?.lyric ?? '').replace(/\u3000/g, ' '),
		translation: lyrics.ytlrc?.lyric ?? lyrics.ttlrc?.lyric ?? lyrics.tlyric?.lyric ?? '',
		roma: lyrics.yromalrc?.lyric ?? lyrics.romalrc?.lyric ?? '',
		dynamic: lyrics.yrc?.lyric ?? '',
		// Snapshot mutable metadata before delegating to the host.
		metadata: JSON.stringify({
			lyricUser: lyrics.lyricUser, transUser: lyrics.transUser,
			roles: lyrics.roles ?? [], source: lyrics.source
		})
	};
}

function contributorsFor(metadata) {
	const { lyricUser, transUser, roles, source } = JSON.parse(metadata);
	const result = { roles: [] };
	if (lyricUser) result.original = { name: lyricUser.nickname, userid: lyricUser.userid };
	if (transUser) result.translation = { name: transUser.nickname, userid: transUser.userid };
	if (source) result.lyricSource = source;
	const seen = new Map();
	for (const role of roles) {
		const artists = role.artistMetaList;
		if (!Array.isArray(artists)) continue;
		if (artists.length === 1 && artists[0].artistName === '无' && artists[0].artistId == 0) continue;
		const key = JSON.stringify(artists);
		if (seen.has(key)) seen.get(key).roleName += '、' + role.roleName;
		else {
			seen.set(key, role);
			result.roles.push(role);
		}
	}
	return result;
}

function parseSnapshot({ original, translation, roma, dynamic }) {
	let rows = parseLyric(original, translation, roma, dynamic);
	if (dynamic.trim()) {
		const approx = original.match(/\[(.*?)\]/g)?.length ?? 0;
		if (approx - rows.length > approx * 0.7) rows = parseLyric(original, translation, roma);
	}
	for (const line of rows) {
		if (line.originalLyric === '') line.isInterlude = true;
	}
	return rows;
}

let latest = null;
let version = 0;
let pending = null;

function playingId() {
	try {
		return betterncm.ncm.getPlaying()?.id;
	} catch {
		return undefined;
	}
}

const sameSong = (a, b) => String(a) === String(b);
const playback = { songId: playingId(), session: 0, ms: null, duration: 0 };
// Load can precede the host updating getPlaying(). Ignore the old host ID
// until that snapshot catches up, including late responses for the old song.
let laggingHostId;
function currentSongId() {
	const id = playingId();
	if (id == null || sameSong(id, laggingHostId)) return playback.songId;
	laggingHostId = undefined;
	return id;
}
const subscribers = new Set();
export function subscribePlayback(handlers) {
	subscribers.add(handlers);
	return () => subscribers.delete(handlers);
}

function publish(lyrics, contributors = {}) {
	const { songId, session } = playback;
	const detail = {
		songId, session, lyrics, contributors,
		hash: `${songId}-${cyrb53(lyrics.map(row => row.originalLyric).join('\\'))}`
	};
	if (lyrics[0]?.unsynced) detail.unsynced = true;
	window.currentLyrics = lyrics.length ? detail : null;
	document.dispatchEvent(new CustomEvent('lyrics-updated', { detail }));
}

function invalidate() {
	version++;
	clearTimeout(pending);
	pending = latest = null;
}

function changeSong(id) {
	if (id == null || sameSong(playback.songId, id)) return false;
	invalidate();
	Object.assign(playback, { songId: id, ms: null, duration: 0, session: playback.session + 1 });
	publish([]);
	return true;
}

export function getPlayback() {
	if (playback.songId == null) playback.songId = playingId();
	return playback;
}

export function playbackTime() {
	const frontend = loadedPlugins.LibFrontendPlay;
	const time = frontend?.enabled && frontend.currentAudioPlayer?.currentTime;
	return Number.isFinite(time) ? time * 1000 : playback.ms;
}

// Capture native events even between page mounts. Never query the host on
// every progress tick when the player and cached song already agree.
function acceptPlayer(id) {
	if (id == null || sameSong(id, playback.songId)) return true;
	const current = playingId();
	if (sameSong(id, laggingHostId)) return false;
	if (current != null && !sameSong(current, id)) return false;
	changeSong(id);
	return true;
}
let loadedSession;
const nativeEvents = {
	Load(id, info) {
		const host = playingId();
		const next = id ?? info?.id ?? host;
		laggingHostId = sameSong(next, host) ? undefined : host;
		if (!changeSong(next) && loadedSession === playback.session) {
			// A reload of the same song starts a new clock but may reuse the lyrics.
			invalidate();
			playback.session++;
		}
		loadedSession = playback.session;
		playback.ms = null;
		playback.duration = Math.max(0, Number(info?.duration) * 1000 || 0);
		subscribers.forEach(s => s.Load?.(playback.songId));
	},
	PlayProgress(id, seconds) {
		if (!acceptPlayer(id)) return;
		playback.ms = Number(seconds) * 1000 || 0;
		subscribers.forEach(s => s.PlayProgress?.(playback.songId, playbackTime()));
	},
	PlayState(id, state) {
		if (!acceptPlayer(id)) return;
		subscribers.forEach(s => s.PlayState?.(playback.songId, state));
	}
};
let listening = false;
function listen() {
	if (listening) return;
	listening = true;
	for (const [name, fn] of Object.entries(nativeEvents)) {
		legacyNativeCmder.appendRegisterCall(name, 'audioplayer', fn);
	}
}
listen();
window.addEventListener('pageshow', listen);
window.addEventListener('pagehide', () => {
	if (!listening) return;
	listening = false;
	invalidate();
	for (const [name, fn] of Object.entries(nativeEvents)) {
		legacyNativeCmder.removeRegisterCall(name, 'audioplayer', fn);
	}
});

function processLyrics(raw, songID) {
	const current = currentSongId();
	const id = songID ?? current;
	if (current != null && !sameSong(id, current)) return;
	const changed = changeSong(id);
	if (!raw || raw.data === -400) {
		if (!changed) {
			invalidate();
			publish([]);
		}
		return;
	}
	const next = snapshot(raw, id);
	if (latest && Object.keys(next).every(key => next[key] === latest[key])) return;
	invalidate();
	const job = version;
	const session = playback.session;
	const valid = () => job === version && session === playback.session &&
		sameSong(id, playback.songId) && sameSong(id, currentSongId());
	latest = next;
	pending = setTimeout(() => {
		pending = null;
		try {
			if (!valid()) return;
			const lyrics = parseSnapshot(next);
			if (valid()) publish(lyrics, lyrics.length ? contributorsFor(next.metadata) : {});
		} catch (error) {
			if (job === version) latest = null;
			console.error('[RNP] Failed to process lyrics', error);
		} finally {
			if (job === version && !valid()) latest = null;
		}
	}, 0);
}

const originalHook = window.onProcessLyrics ?? (x => x);
window.onProcessLyrics = function (raw, songID) {
	try {
		processLyrics(raw, songID);
	} catch (error) {
		console.warn('[RNP] Could not snapshot lyrics', error);
	}
	return originalHook.apply(this, arguments);
};
