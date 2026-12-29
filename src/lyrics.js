import { getPlayback, playbackTime, subscribePlayback } from './lyric-provider.js';
import { upperBoundTime } from './liblyric/index.ts';
import { getSetting, setSetting, copyTextToClipboard } from './utils.js';
import { showContextMenu } from './context-menu';
import './lyrics.scss';

const { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } = React;
const players = new Map();
function playerNode(selector) {
	let node = players.get(selector);
	if (!node?.isConnected) {
		node = document.querySelector(selector);
		players.set(selector, node);
	}
	return node;
}
const isFMSession = () => {
	const fm = playerNode('.m-player-fm');
	return !!fm && !fm.classList.contains('f-dn');
};
const isPlaying = fm => !!playerNode(fm ? '.m-player-fm .btnp' : '#main-player .btnp')?.classList.contains('btnp-pause');

const seekListeners = new Set();
let seekWrapper;
function subscribeSeek(listener) {
	if (!seekListeners.size) {
		const original = channel.call;
		const wrapper = function (name, ...args) {
			if (name === 'audioplayer.seek' && wrapper === seekWrapper) {
				const seconds = Number(args[1]?.[2]);
				if (Number.isFinite(seconds)) seekListeners.forEach(fn => fn(Math.trunc(seconds * 1000)));
			}
			return original.call(this, name, ...args);
		};
		seekWrapper = wrapper;
		channel.call = wrapper;
		wrapper.restore = () => { if (channel.call === wrapper) channel.call = original; };
	}
	seekListeners.add(listener);
	return () => {
		if (!seekListeners.delete(listener) || seekListeners.size) return;
		seekWrapper.restore();
		seekWrapper = null;
	};
}

// Keep separate cursors for the sung line and staggered scroll target.
function locate(rows, time, cursor) {
	let index = cursor.index;
	if (time >= cursor.time && time - cursor.time < 1500) {
		const stop = index + 8;
		while (index + 1 < rows.length && rows[index + 1].time <= time) {
			if (index === stop) {
				index = upperBoundTime(rows, time) - 1;
				break;
			}
			index++;
		}
	} else {
		index = upperBoundTime(rows, time) - 1;
	}
	cursor.time = time;
	cursor.index = index;
	return Math.max(0, index);
}

function locatePlayback(rows, time, clock, reset) {
	if (reset) {
		clock.sung = {};
		clock.ahead = {};
	}
	let line = locate(rows, time, clock.sung);
	const scroll = clock.stagger ? locate(rows, time + 200, clock.ahead) : line;
	const last = rows[line];
	if (line === rows.length - 1 && last.duration && time > last.time + last.duration + 500) line++;
	return { line, scroll };
}

const customOpacityFunc = localStorage.getItem('rnp-custom-opacity-func', null) ? new Function('offset', localStorage.getItem('rnp-custom-opacity-func')) : null;
const customBlurFunc = localStorage.getItem('rnp-custom-blur-func', null) ? new Function('offset', localStorage.getItem('rnp-custom-blur-func')) : null;
const customScaleFunc = localStorage.getItem('rnp-custom-scale-func', null) ? new Function('offset', localStorage.getItem('rnp-custom-scale-func')) : null;

const EMPTY = [];
function prepareLyrics(detail) {
	const lyrics = detail?.lyrics ?? EMPTY;
	const allToNonInterlude = [], nonInterludeToAll = [];
	let hasTranslation = false, hasRomaji = false, hasKaraoke = false;
	const trailing = lyrics.map((line, index) => {
		if (!line.isInterlude && line.originalLyric !== '') nonInterludeToAll.push(index);
		allToNonInterlude.push(Math.max(0, nonInterludeToAll.length - 1));
		hasTranslation ||= !!line.translatedLyric;
		hasRomaji ||= !!line.romanLyric;
		hasKaraoke ||= !!line.dynamicLyric;
		const indexes = [];
		line.dynamicLyric?.forEach((word, i) => { if (word.trailing) indexes.push(i); });
		return indexes.length ? indexes : EMPTY;
	});
	return {
		lyrics, trailing, allToNonInterlude, nonInterludeToAll, hasTranslation, hasRomaji, hasKaraoke,
		isUnsynced: detail?.unsynced ?? lyrics[0]?.unsynced ?? false,
		isPureMusic: lyrics.length === 1 || (lyrics.length <= 10 && lyrics.some(x => x.originalLyric?.includes('纯音乐'))),
		contributors: detail?.contributors
	};
}

function initialTime(isFM) {
	const ms = playbackTime();
	if (ms != null) return ms;
	const player = isFM ? '.m-player-fm' : '#main-player';
	const time = playerNode(player + ' time.now')?.textContent.trim();
	if (!time || !/^\d+(?::\d+){1,2}$/.test(time)) return 0;
	return time.split(':').reduce((seconds, n) => seconds * 60 + Number(n), 0) * 1000;
}

function useSetting(name, fallback) {
	return useState(() => getSetting(name, fallback));
}

export function Lyrics({ isFM = false }) {
	const containerRef = useRef(null);
	const [data, setData] = useState(() => ({ ...prepareLyrics(window.currentLyrics), revision: 0 }));
	const { lyrics, hasTranslation, hasRomaji, hasKaraoke, isUnsynced, isPureMusic } = data;
	const _lyrics = useRef(lyrics);
	const [fontSize, setFontSize] = useSetting('lyric-font-size', 32);
	const [lyricFade, setLyricFade] = useSetting('lyric-fade', false);
	const [lyricZoom, setLyricZoom] = useSetting('lyric-zoom', false);
	const [lyricBlur, setLyricBlur] = useSetting('lyric-blur', false);
	const [lyricRotate, setLyricRotate] = useSetting('lyric-rotate', false);
	const [RotateCurvature, setRotateCurvature] = useSetting('rotate-curvature', 30);
	const [showTranslation, setShowTranslation] = useSetting('show-translation', true);
	const [showRomaji, setShowRomaji] = useSetting('show-romaji', true);
	const [useKaraokeLyrics, setUseKaraokeLyrics] = useSetting('use-karaoke-lyrics', true);
	const [karaokeAnimation, setKaraokeAnimation] = useSetting('karaoke-animation', 'float');
	const [currentLyricAlignmentPercentage, setCurrentLyricAlignmentPercentage] = useSetting('current-lyric-alignment-percentage', 50);
	const [lyricGlow, setLyricGlow] = useSetting('lyric-glow', true);

	const [overviewMode, setOverviewMode] = useState(false);
	const [overviewModeScrolling, setOverviewModeScrolling] = useState(false);
	const exitOverviewModeScrollingTimeout = useRef(null);
	const overviewContainerRef = useRef(null);
	const [pageVisible, setPageVisible] = useState(!document.hidden);
	const visibleRef = useRef(pageVisible);
	const overview = overviewMode || isUnsynced;
	const suspended = !pageVisible || overview;
	const [focus, setFocus] = useState(null);
	const scrollingMode = focus !== null;
	const manual = useRef(null);
	const exitScrollingModeTimeout = useRef(null);
	const wheelFrame = useRef(null);
	const shouldTransit = useRef(false);
	const [clock] = useState(() => ({
		ms: initialTime(isFM), session: getPlayback().session, offset: parseInt(getSetting('lyric-offset', 0)) || 0,
		stagger: getSetting('lyric-stagger', true), sung: {}, ahead: {},
		frame: { line: 0, scroll: 0, playing: isPlaying(isFM), songId: getPlayback().songId ?? '0', seek: 0 }
	}));
	const [frame, setFrame] = useState(clock.frame);
	const { line: currentLine, scroll: currentLineForScrolling, playing: playState, seek: seekCounter } = frame;
	const scrollingFocusLine = focus ?? currentLine;

	const cancelExitScrollingModeTimeout = useCallback(() => {
		clearTimeout(exitScrollingModeTimeout.current);
		exitScrollingModeTimeout.current = null;
	}, []);
	const stopScrolling = useCallback(() => {
		cancelExitScrollingModeTimeout();
		cancelAnimationFrame(wheelFrame.current);
		wheelFrame.current = null;
		if (manual.current !== null) {
			manual.current = null;
			setFocus(null);
		}
	}, [cancelExitScrollingModeTimeout]);
	const exitScrollingModeSoon = useCallback((timeout = 2500) => {
		cancelExitScrollingModeTimeout();
		if (!clock.frame.playing || manual.current === null) return;
		exitScrollingModeTimeout.current = setTimeout(stopScrolling, timeout);
	}, [clock, stopScrolling, cancelExitScrollingModeTimeout]);

	const sync = useCallback((reset = false, seek = false, playing = clock.frame.playing, songId = clock.frame.songId) => {
		const { line, scroll } = locatePlayback(_lyrics.current, clock.ms + clock.offset, clock, reset);
		const prev = clock.frame;
		if (!seek && line === prev.line && scroll === prev.scroll && playing === prev.playing && songId === prev.songId) return;
		clock.frame = { line, scroll, playing, songId, seek: prev.seek + Number(seek) };
		if (visibleRef.current) setFrame(clock.frame);
	}, [clock]);

	useLayoutEffect(() => {
		let pageActive = true;
		const refreshVisibility = () => {
			const visible = pageActive && !document.hidden;
			if (visible === visibleRef.current) return;
			visibleRef.current = visible;
			shouldTransit.current = false;
			if (visible) sync(true, true, isPlaying(isFM));
			else stopScrolling();
			setPageVisible(visible);
		};
		const onPage = ({ detail }) => {
			if (!detail || (typeof detail.isFM === 'boolean' && detail.isFM !== isFM)) return;
			pageActive = detail.visible !== false && detail.exclusiveMode !== 'song-info-only';
			refreshVisibility();
		};
		const resetClock = id => {
			clock.session = getPlayback().session;
			clock.ms = 0;
			stopScrolling();
			shouldTransit.current = false;
			sync(true, true, isPlaying(isFM), id);
		};
		const onLyrics = ({ detail }) => {
			if (!detail || (detail.lyrics?.length && isFM !== isFMSession())) return;
			if (!detail.amend) stopScrolling();
			shouldTransit.current = !!detail.amend;
			const next = prepareLyrics(detail);
			_lyrics.current = next.lyrics;
			setData(prev => ({ ...next, revision: prev.revision + 1 }));
			if (!next.lyrics.length || clock.session !== getPlayback().session) {
				resetClock(getPlayback().songId);
			} else {
				clock.ms = playbackTime() ?? clock.ms;
				sync(true, true);
			}
		};
		const onPlayState = id => {
			if (isFM !== isFMSession()) return;
			const playing = isPlaying(isFM);
			sync(false, false, playing, id);
			if (playing) exitScrollingModeSoon();
			else cancelExitScrollingModeTimeout();
		};
		const onProgress = (id, ms) => {
			if (isFM !== isFMSession()) return;
			const previous = clock.ms;
			const changed = clock.session !== getPlayback().session;
			clock.session = getPlayback().session;
			clock.ms = ms;
			if (!visibleRef.current && !changed && id === clock.frame.songId) return;
			shouldTransit.current = !changed;
			sync(changed, changed || ms < previous - 10, clock.frame.playing, id);
		};
		const unsubscribe = subscribeSeek(ms => {
			if (isFM !== isFMSession()) return;
			clock.ms = ms;
			stopScrolling();
			shouldTransit.current = true;
			sync(true, true);
		});
		const onOffset = e => {
			const offset = parseInt(e.detail) || 0;
			if (offset === clock.offset) return;
			clock.offset = offset;
			sync(true, true);
		};
		const onStagger = e => {
			clock.stagger = e.detail ?? true;
			sync(true);
		};
		const events = {
			'lyrics-updated': onLyrics, 'rnp-page-state': onPage, visibilitychange: refreshVisibility,
			'rnp-global-offset': onOffset, 'rnp-lyric-stagger': onStagger
		};
		for (const [name, fn] of Object.entries(events)) document.addEventListener(name, fn);
		const unsubscribePlayback = subscribePlayback({
			Load: resetClock, PlayState: onPlayState, PlayProgress: onProgress
		});
		sync(true);
		return () => {
			for (const [name, fn] of Object.entries(events)) document.removeEventListener(name, fn);
			unsubscribePlayback();
			unsubscribe();
			cancelExitScrollingModeTimeout();
			clearTimeout(exitOverviewModeScrollingTimeout.current);
			cancelAnimationFrame(wheelFrame.current);
		};
	}, [clock, isFM, sync, stopScrolling, exitScrollingModeSoon, cancelExitScrollingModeTimeout]);

	const jumpToTime = useCallback(time => {
		const { songId, playing } = clock.frame;
		channel.call('audioplayer.seek', () => {}, [
			songId, `${songId}|seek|${Math.random().toString(36).substring(6)}`, (time - clock.offset) / 1000
		]);
		if (!playing) playerNode(isFM ? '.m-player-fm .btnp' : '#main-player .btnp')?.click();
	}, [clock, isFM]);

	const scrollingFocusOnLine = useCallback(line => {
		if (line == null || manual.current === line) return;
		cancelExitScrollingModeTimeout();
		shouldTransit.current = true;
		manual.current = line;
		setFocus(line);
	}, [cancelExitScrollingModeTimeout]);

	useEffect(() => {
		if (suspended) {
			stopScrolling();
			return;
		}
		const container = containerRef.current;
		const onWheel = e => {
			e.stopPropagation();
			e.preventDefault();
			const direction = Math.sign(e.deltaY);
			if (!direction) return;
			const rows = _lyrics.current;
			for (let i = (manual.current ?? clock.frame.line) + direction; i >= 0 && i < rows.length; i += direction) {
				if (!rows[i].isInterlude && rows[i].originalLyric !== '') {
					manual.current = i;
					break;
				}
			}
			if (wheelFrame.current !== null || manual.current === null) return;
			wheelFrame.current = requestAnimationFrame(() => {
				wheelFrame.current = null;
				shouldTransit.current = true;
				setFocus(manual.current);
				exitScrollingModeSoon();
			});
		};
		const onScroll = e => e.stopPropagation();
		const leave = () => exitScrollingModeSoon(0);
		container.addEventListener('wheel', onWheel, { passive: false });
		container.addEventListener('scroll', onScroll);
		document.addEventListener('mouseleave', leave);
		return () => {
			container.removeEventListener('wheel', onWheel);
			container.removeEventListener('scroll', onScroll);
			document.removeEventListener('mouseleave', leave);
			cancelAnimationFrame(wheelFrame.current);
			wheelFrame.current = null;
		};
	}, [clock, suspended, stopScrolling, exitScrollingModeSoon]);

	useEffect(() => {
		const events = {
			'rnp-lyric-font-size': e => setFontSize(e.detail ?? 32),
			'rnp-lyric-fade': e => setLyricFade(e.detail ?? false),
			'rnp-lyric-zoom': e => setLyricZoom(e.detail ?? false),
			'rnp-lyric-blur': e => setLyricBlur(e.detail ?? false),
			'rnp-lyric-rotate': e => setLyricRotate(e.detail ?? false),
			'rnp-rotate-curvature': e => setRotateCurvature(e.detail ?? 30),
			'rnp-karaoke-animation': e => setKaraokeAnimation(e.detail ?? 'float'),
			'rnp-current-lyric-alignment-percentage': e => setCurrentLyricAlignmentPercentage(parseInt(e.detail) || 50),
			'rnp-lyric-glow': e => setLyricGlow(e.detail ?? true)
		};
		for (const [name, fn] of Object.entries(events)) document.addEventListener(name, fn);
		return () => {
			for (const [name, fn] of Object.entries(events)) document.removeEventListener(name, fn);
		};
	}, []);

	const containerHeight = useLyricLayout({
		containerRef, isFM, suspended, data, fontSize, showTranslation, showRomaji, useKaraokeLyrics, karaokeAnimation,
		lyricFade, lyricZoom, lyricBlur, lyricRotate, RotateCurvature, currentLyricAlignmentPercentage,
		currentLineForScrolling, scrollingMode, scrollingFocusLine, lyricStagger: clock.stagger, shouldTransit
	});
	const lineNodes = useMemo(() => suspended ? null : (
		<>
			{lyrics.map((line, index) => {
				const active = index === currentLine;
				return <Line
					key={index}
					id={index}
					line={line}
					revision={data.revision}
					trailing={data.trailing[index]}
					offset={Math.sign(index - currentLine)}
					clock={clock}
					currentTime={active ? clock.ms + clock.offset : 0}
					seekCounter={Math.abs(index - currentLine) <= 10 ? seekCounter : 0}
					playState={index <= currentLine && index >= currentLine - 10 && playState}
					showTranslation={showTranslation}
					showRomaji={showRomaji}
					useKaraokeLyrics={useKaraokeLyrics}
					jumpToTime={isPureMusic ? noop : jumpToTime}
					karaokeAnimation={karaokeAnimation}
					outOfRangeKaraoke={Math.abs(index - currentLine) > 10}
					lyricGlow={lyricGlow}
				/>;
			})}
			<Contributors revision={data.revision} contributors={data.contributors} />
		</>
	), [suspended, data, lyrics, currentLine, clock, seekCounter, playState, showTranslation, showRomaji,
		useKaraokeLyrics, isPureMusic, jumpToTime, karaokeAnimation, lyricGlow]);

	// Overview mode related

	useLayoutEffect(() => {
		if (!overviewMode || !pageVisible) return;
		if (overviewModeScrolling) return;
		if (!overviewContainerRef.current) return;
		const container = overviewContainerRef.current;
		const current = container.querySelector('.rnp-lyrics-overview-line.current');
		if (!current) return;
		const scrollTop = current.offsetTop - container.clientHeight / 2 + current.clientHeight / 2;
		container.scrollTop = scrollTop;
	}, [overviewMode, pageVisible, showRomaji, showTranslation]);

	useEffect(() => {
		if (!overviewMode || !pageVisible) return;
		if (overviewModeScrolling) return;
		if (!overviewContainerRef.current) return;
		const container = overviewContainerRef.current;
		const current = container.querySelector('.rnp-lyrics-overview-line.current');
		if (!current) return;
		const scrollTop = current.offsetTop - container.clientHeight / 2 + current.clientHeight / 2;
		container.scrollTo({ top: scrollTop, behavior: 'smooth' });
	}, [currentLine, overviewModeScrolling]);

	const exitOverviewModeScrollingSoon = useCallback((timeout = 3000) => {
		cancelExitOverviewModeScrollingTimeout();
		exitOverviewModeScrollingTimeout.current = setTimeout(() => {
			setOverviewModeScrolling(false);
		}, timeout);
	}, []);

	const cancelExitOverviewModeScrollingTimeout = useCallback(() => {
		if (exitOverviewModeScrollingTimeout.current) {
			clearTimeout(exitOverviewModeScrollingTimeout.current);
			exitOverviewModeScrollingTimeout.current = null;
		}
	}, []);

	useLayoutEffect(() => {
		if (!overview || !pageVisible) {
			cancelExitOverviewModeScrollingTimeout();
			setOverviewModeScrolling(false);
		}
		return cancelExitOverviewModeScrollingTimeout;
	}, [overview, pageVisible, cancelExitOverviewModeScrollingTimeout]);

	const overviewModeSelectAll = useCallback(() => {
		const container = overviewContainerRef.current;
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNodeContents(container);
		selection.removeAllRanges();
		selection.addRange(range);
	}, [overviewContainerRef]);

	return (
		<>
			<div
				className={`rnp-lyrics ${scrollingMode ? 'scrolling' : ''} ${isPureMusic ? 'pure-music' : ''} ${(overviewMode || isUnsynced) ? 'overview-mode-hide' : ''}`}
				ref={containerRef}
				style={{
					fontSize: `${fontSize}px`,
				}}>
				{lineNodes}
			</div>
			<Scrollbar
				nonInterludeToAll={data.nonInterludeToAll}
				allToNonInterlude={data.allToNonInterlude}
				currentLine={currentLine}
				containerHeight={containerHeight}
				scrollingMode={scrollingMode}
				scrollingFocusLine={scrollingFocusLine}
				scrollingFocusOnLine={scrollingFocusOnLine}
				exitScrollingModeSoon={exitScrollingModeSoon}
				stopScrolling={stopScrolling}
				overviewMode={suspended}
			/>
			<div className="rnp-lyrics-switch">
				<button
					className={`
						rnp-lyrics-switch-btn
						rnp-lyrics-switch-btn-top
						rnp-lyrics-switch-btn-placeholder
					`}
					style={{visibility: 'hidden'}}
				>
				</button>
				{
					!isUnsynced && <button
						className={`
							rnp-lyrics-switch-btn
							rnp-lyrics-switch-btn-top
							rnp-lyrics-switch-btn-overview-mode
							${overviewMode ? 'active' : ''}
						`}
						title="复制模式"
						onClick={() => {
							cancelExitOverviewModeScrollingTimeout();
							setOverviewModeScrolling(false);
							setOverviewMode(!overviewMode);
						}}>
						<svg style={{transform: 'translate(-2px, -2px)'}} xmlns="http://www.w3.org/2000/svg" height="20" width="20"><path d="M4.146 14.854v-1.396h6.792v1.396Zm0-2.937v-1.396h11.729v1.396Zm0-2.959V7.562h11.729v1.396Zm0-2.937V4.625h11.729v1.396Z"/></svg>
					</button>
				}
				{
					(overviewMode || isUnsynced) &&
					<button
						className={`
							rnp-lyrics-switch-btn
							rnp-lyrics-switch-btn-top
							rnp-lyrics-switch-btn-select-all
						`}
						title="全选"
						onClick={() => {
							overviewModeSelectAll();
						}}>
						<svg style={{transform: 'translate(-1px, 0px)'}} xmlns="http://www.w3.org/2000/svg" height="20" width="20"><path d="M4.583 16.833q-.583 0-.989-.406t-.406-.989h1.395Zm-1.395-3v-1.479h1.395v1.479Zm0-3.083V9.271h1.395v1.479Zm0-3.083V6.188h1.395v1.479Zm0-3.084q0-.583.406-.989t.989-.406v1.395Zm2.874 9.375V6.062h7.896v7.896Zm.126 2.875v-1.395h1.479v1.395Zm0-12.25V3.188h1.479v1.395Zm1.27 7.979h5.104V7.458H7.458Zm1.813 4.271v-1.395h1.479v1.395Zm0-12.25V3.188h1.479v1.395Zm3.083 12.25v-1.395h1.479v1.395Zm0-12.25V3.188h1.479v1.395Zm3.084 12.25v-1.395h1.395q0 .583-.406.989t-.989.406Zm0-3v-1.479h1.395v1.479Zm0-3.083V9.271h1.395v1.479Zm0-3.083V6.188h1.395v1.479Zm0-3.084V3.188q.583 0 .989.406t.406.989Z" transform="scale(0.8)"/></svg>
					</button>
				}
				<div className="rnp-lyrics-switch-btn-divider"/>
				<button
					className={`
						rnp-lyrics-switch-btn
						generate-gpt-translation-btn
					`}
					style={{display: 'none', marginBottom: '10px'}}
					title="使用 ChatGPT 生成翻译"
					onClick={async () => {
						if (window.generateGPTTranslation) {
							await window.generateGPTTranslation();
						}
					}}>
						<svg viewBox="0 0 24 24" role="img" xmlns="http://www.w3.org/2000/svg"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg>
					</button>
				<button
					className={`
						rnp-lyrics-switch-btn
						${showTranslation ? 'active' : ''}
						${hasTranslation ? '' : 'unavailable'}
					`}
					title="翻译"
					onClick={() => {
						setSetting("show-translation", !showTranslation);
						setShowTranslation(!showTranslation);
					}}>译</button>
				<button
					className={`
						rnp-lyrics-switch-btn
						${showRomaji ? 'active' : ''}
						${hasRomaji ? '' : 'unavailable'}
					`}
					title="罗马音"
					onClick={() => {
						setSetting("show-romaji", !showRomaji);
						setShowRomaji(!showRomaji);
					}}>音</button>
				<button
					className={
						`rnp-lyrics-switch-btn
						${useKaraokeLyrics ? 'active' : ''}
						${hasKaraoke ? '' : 'unavailable'}
					`}
					title="逐字歌词"
					onClick={() => {
						setSetting("use-karaoke-lyrics", !useKaraokeLyrics);
						setUseKaraokeLyrics(!useKaraokeLyrics);
					}}>逐字</button>
			</div>
			{
				overview && pageVisible &&
				<LyricOverview
					revision={data.revision}
					lyrics={lyrics}
					currentLine={currentLine}
					showRomaji={showRomaji}
					showTranslation={showTranslation}
					jumpToTime={jumpToTime}
					isUnsynced={isUnsynced}
					overviewContainerRef={overviewContainerRef}
					setOverviewModeScrolling={setOverviewModeScrolling}
					exitOverviewModeScrollingSoon={exitOverviewModeScrollingSoon}
					cancelScrollTimeout={cancelExitOverviewModeScrollingTimeout}
				/>
			}
		</>
	);
}

const noop = () => {};

// Only the layout pass owns the inline geometry. React owns row content and playback.
function useLyricLayout({
	containerRef, isFM, suspended, data, fontSize, showTranslation, showRomaji, useKaraokeLyrics, karaokeAnimation,
	lyricFade, lyricZoom, lyricBlur, lyricRotate, RotateCurvature, currentLyricAlignmentPercentage,
	currentLineForScrolling, scrollingMode, scrollingFocusLine, lyricStagger, shouldTransit
}) {
	const { lyrics } = data;
	const heights = useRef([]);
	const [size, setSize] = useState({ width: 0, height: 0 });
	const [revision, refresh] = React.useReducer(n => n + 1, 0);
	const previousFocusedLineRef = useRef(0);
	const windowRef = useRef(null);
	const { height: containerHeight, width: containerWidth } = size;

	useLayoutEffect(() => {
		if (suspended) return;
		const container = containerRef.current;
		let raf = null;
		const invalidate = () => {
			if (raf !== null) return;
			raf = requestAnimationFrame(() => {
				raf = null;
				refresh();
			});
		};
		const onRecalc = ({ detail }) => {
			if (typeof detail?.isFM === 'boolean' && detail.isFM !== isFM) return;
			invalidate();
		};
		const observer = new ResizeObserver(entries => {
			const { width, height } = entries[0].contentRect;
			if (width <= 0 || height <= 0) return;
			shouldTransit.current = false;
			setSize(prev => prev.width === width && prev.height === height ? prev : { width, height });
		});
		observer.observe(container);
		window.addEventListener('recalc-lyrics', onRecalc);
		document.fonts?.addEventListener?.('loadingdone', invalidate);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(raf);
			window.removeEventListener('recalc-lyrics', onRecalc);
			document.fonts?.removeEventListener?.('loadingdone', invalidate);
		};
	}, [containerRef, suspended, isFM, shouldTransit]);

	// Row observations handle font swaps, CSS size changes and the karaoke window
	// boundary. Transforms never affect the observed layout box.
	useLayoutEffect(() => {
		windowRef.current = null;
		shouldTransit.current = false;
		if (suspended) return;
		const rows = Array.from(containerRef.current.children);
		const indexes = new Map(rows.map((row, index) => [row, index]));
		const measured = rows.map(row => row.clientHeight);
		heights.current = measured;
		const observer = new ResizeObserver(entries => {
			let dirty = false;
			for (const entry of entries) {
				const i = indexes.get(entry.target);
				const height = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height);
				if (i === undefined || measured[i] === height || (!height && !entry.contentRect.width)) continue;
				measured[i] = height;
				dirty = true;
			}
			if (dirty) refresh();
		});
		rows.forEach(row => observer.observe(row));
		return () => observer.disconnect();
	}, [containerRef, suspended, data, fontSize, showTranslation, showRomaji, useKaraokeLyrics, karaokeAnimation, shouldTransit]);

	useLayoutEffect(() => {
		if (suspended || !containerHeight || !containerWidth) return;
		const rows = containerRef.current.children;
		const measured = heights.current;
		const viewport = window.innerHeight || containerHeight;
		const space = fontSize * 1.2;
		const delayByOffset = (offset) => {

			if (currentLineForScrolling == previousFocusedLineRef.current || scrollingMode) {
				return 0;
			}
			if (!lyricStagger) {
				return 0;
			}
			let sign = currentLineForScrolling - previousFocusedLineRef.current > 0 ? 1 : -1;
			offset = Math.max(-4, Math.min(4, offset)) * sign + 4;
			return offset * 50;
		};
		const scaleByOffset = (offset) => {
			if (!lyricZoom) return 1;
			if (customScaleFunc) {
				try {
					return customScaleFunc(offset);
				} catch (e) {
					console.error('Error in custom scale function', e);
				}
			}
			offset = Math.abs(offset);
			offset =  Math.max(1 - offset * 0.2, 0);
			return offset * offset * offset /* offset*/ * 0.3 + 0.7;
		};
		const blurByOffset = (offset) => {
			if (!lyricBlur || scrollingMode) return 0;
			if (customBlurFunc) {
				try {
					return customBlurFunc(offset);
				} catch (e) {
					console.error('Error in custom blur function', e);
				}
			}
			offset = Math.abs(offset);
			if (offset == 0) return 0;
			return Math.min(0.5 + 1 * offset, 4.5);
		};
		const opacityByOffset = (offset) => {
			if (!lyricFade || scrollingMode) return 1;
			if (customOpacityFunc) {
				try {
					return customOpacityFunc(offset);
				} catch (e) {
					console.error('Error in custom opacity function', e);
				}
			}
			offset = Math.abs(offset);
			if (offset <= 1) return 1;
			return Math.max(1 - 0.4 * (offset - 1), 0);
		};
		const setRotateTransform = (line, yOffset, height) => {
			if (!lyricRotate) return;
			const origin = [-120 + (RotateCurvature - 25), -(yOffset + height / 2)];
			const len = Math.sqrt(origin[0] * origin[0] + origin[1] * origin[1]);
			line.rotate = Math.min(yOffset / viewport * -RotateCurvature, 90);

			const deg = line.rotate + Math.atan2(origin[1], origin[0]) * 180 / Math.PI;
			line.extraTop = Math.sin(deg * Math.PI / 180) * len - origin[1];
			line.left = Math.cos(deg * Math.PI / 180) * len - origin[0];

			const opacity = 1 - (1 * Math.abs(yOffset * 2 / viewport) ** 1.15 * 1.2);
			line.opacity = Math.max(opacity, 0);
			if (opacity <= -1.5) line.outOfRangeHidden = true;
			else if (line.outOfRangeHidden) delete line.outOfRangeHidden;
		};

		const last = lyrics.length;
		const current = Math.max(0, Math.min(last - 1, scrollingMode ? scrollingFocusLine : currentLineForScrolling));
		const top = last ? containerHeight * currentLyricAlignmentPercentage / 100 - measured[current] / 2
			: (containerHeight - measured[0]) / 2;
		const previous = windowRef.current;
		const nearby = previous && current >= previous.first && current <= previous.end;
		const animate = nearby && (shouldTransit.current || scrollingMode);
		const anchor = nearby ? previous.current : current;
		// Leave a full viewport on either side for stagger, shadows and rapid scrolling.
		// Arbitrary user transforms and rotation can bring distant lines back on screen.
		const full = lyricRotate || (lyricZoom && customScaleFunc);
		let first = current, end = current;
		const place = (i, y, scale) => {
			const offset = i - current;
			const effectOffset = i === last && last ? offset - 1 : offset;
			const state = { opacity: i === current ? 1 : opacityByOffset(effectOffset) };
			if (i !== current) setRotateTransform(state, top - y, measured[i] * scale);
			const row = rows[i];
			const style = row.style;
			const inPrevious = previous && i >= previous.first && i <= previous.end;
			const blur = blurByOffset(effectOffset);
			style.transitionDuration = animate && inPrevious ? '500ms' : '0ms';
			style.transitionDelay = animate && inPrevious ? delayByOffset(offset) + 'ms' : '0ms';
			style.transform = (state.left ? 'translateX(' + state.left + 'px) ' : '') +
				'translateY(' + (y + (state.extraTop ?? 0)) + 'px) scale(' + scale + ')' +
				(state.rotate ? ' rotate(' + state.rotate + 'deg)' : '');
			style.opacity = state.opacity;
			style.filter = blur ? 'blur(' + blur + 'px)' : 'none';
			style.visibility = state.outOfRangeHidden ? 'hidden' : 'visible';
		};

		place(current, top, 1);
		let y = top;
		for (let i = current - 1; i >= 0; i--) {
			const scale = scaleByOffset(current - i);
			y -= measured[i] * scale + space;
			place(i, y, scale);
			first = i;
			if (!full && y < -containerHeight && i <= anchor) break;
		}
		y = top;
		let height = measured[current] + (lyrics[current]?.isInterlude && !scrollingMode ? 50 : 0);
		for (let i = current + 1; i <= last; i++) {
			y += height + (i === last ? Math.min(space * 1.5, 90) : space);
			const scale = scaleByOffset(i === last ? i - current - 1 : i - current);
			place(i, y, scale);
			end = i;
			height = measured[i] * scale;
			if (!full && y > containerHeight * 2 && i >= anchor) break;
		}
		// Retire only rows that have left the overscan window.
		if (previous) {
			for (let i = previous.first; i < first && i <= previous.end; i++) rows[i].removeAttribute('style');
			for (let i = previous.end; i > end && i >= previous.first; i--) rows[i].removeAttribute('style');
		} else {
			for (let i = 0; i < first; i++) rows[i].removeAttribute('style');
			for (let i = end + 1; i <= last; i++) rows[i].removeAttribute('style');
		}
		windowRef.current = { first, end, current };
		previousFocusedLineRef.current = currentLineForScrolling;
	}, [containerRef, suspended, lyrics, data, currentLineForScrolling, scrollingMode, scrollingFocusLine,
		containerHeight, containerWidth, fontSize, showTranslation, showRomaji, useKaraokeLyrics, karaokeAnimation,
		lyricFade, lyricZoom, lyricBlur, lyricRotate, RotateCurvature, currentLyricAlignmentPercentage,
		lyricStagger, revision, shouldTransit]);

	return containerHeight;
}

const Line = React.memo(function Line(props) {
	const { offset } = props;
	const karaokeAnimationFloat = (word) => {
		if (offset !== 0){
			return {
				transitionDuration: `200ms`,
				transitionDelay: `0ms`,
			};
		}
		if (props.playState == false && word.time + word.duration - props.currentTime > 0) {
			return {
				transitionDuration: `0s`,
				transitionDelay: `0ms`,
				opacity: Math.max(0.4 + 0.6 * (props.currentTime - word.time) / word.duration, 0.4),
				transform: `translateY(-${Math.max((props.currentTime - word.time) / word.duration * 2, 0)}px)`
			};
		}
		return {
			transitionDuration: `${word.duration}ms, ${word.duration + 150}ms`,
			transitionDelay: `${word.time - props.currentTime}ms`
		};
	};
	const karaokeAnimationSlide = (word) => {
		if (offset !== 0){
			return {
				transitionDuration: `0ms, 0ms, 0.5s`,
				transitionDelay: `0ms`,
			};
		}
		if (props.playState == false && word.time + word.duration - props.currentTime > 0) {
			return {
				transitionDuration: `0s, 0s, 0.5s`,
				transitionDelay: `0ms`,
				transform: `translateY(-${Math.max((props.currentTime - word.time) / word.duration * 1, 0)}px)`,
				WebkitMaskPositionX: `${100 - Math.max((props.currentTime - word.time) / word.duration * 100, 0)}%`
			};
		}
		return {
			transitionDuration: `${word.duration}ms, ${word.duration * 0.8}ms, 0.5s`,
			transitionDelay: `${word.time - props.currentTime}ms, ${word.time - props.currentTime + word.duration * 0.5}ms, 0ms`
		};
	};
	const getKaraokeAnimation = (word) => {
		if (props.karaokeAnimation == 'float') {
			return karaokeAnimationFloat(word);
		} else if (props.karaokeAnimation == 'slide') {
			return karaokeAnimationSlide(word);
		}
	};


	const karaokeLineRef = useRef(null);
	const karaoke = !!props.line.dynamicLyric && props.useKaraokeLyrics && !props.outOfRangeKaraoke;
	useRefresh(karaokeLineRef, offset === 0 && karaoke, props.seekCounter, karaoke && props.karaokeAnimation);
	useEffect(() => {
		if (offset > 0 || !karaoke || !props.lyricGlow || !props.trailing.length) return;
		const animations = [];
		for (const index of props.trailing) {
			const glowTarget = karaokeLineRef.current?.children[index];
			if (!glowTarget) continue;
			const word = props.line.dynamicLyric[index];
			const elapsed = props.clock.ms + props.clock.offset - word.time;
			const fadeIn = word.duration * 0.6;
			const keep = word.duration * 0.4;
			const duration = word.duration + 500;
			// Let a sustained note finish fading across a line change.
			if (elapsed >= duration || (offset < 0 && elapsed < 0)) continue;
			const glowAnimation = glowTarget.animate([
				{filter: 'drop-shadow(0 0 0px rgba(var(--rnp-accent-color-shade-2-rgb), 0)) drop-shadow(0 0 0px rgba(var(--rnp-accent-color-shade-2-rgb), 0))'},
				{filter: 'drop-shadow(0 0 15px rgba(var(--rnp-accent-color-shade-2-rgb), 1)) drop-shadow(0 0 10px rgba(var(--rnp-accent-color-shade-2-rgb), 0.5))', offset: fadeIn / duration},
				{filter: 'drop-shadow(0 0 15px rgba(var(--rnp-accent-color-shade-2-rgb), 1)) drop-shadow(0 0 10px rgba(var(--rnp-accent-color-shade-2-rgb), 0.5))', offset: (fadeIn + keep) / duration},
				{filter: 'drop-shadow(0 0 0px rgba(var(--rnp-accent-color-shade-2-rgb), 0)) drop-shadow(0 0 0px rgba(var(--rnp-accent-color-shade-2-rgb), 0))', offset: 1}
			], {
				duration: duration,
				fill: 'none'
			});
			if (!props.clock.frame.playing) glowAnimation.pause();
			glowAnimation.currentTime = elapsed;
			animations.push(glowAnimation);
		}
		return () => animations.forEach(animation => animation.cancel());
	}, [offset, karaoke, props.line, props.trailing, props.karaokeAnimation, props.lyricGlow,
		props.playState, props.seekCounter, props.clock, props.revision]);

	return (
		<div
			className={`rnp-lyrics-line ${offset < 0 ? 'passed' : ''} ${props.line.isInterlude ? 'rnp-interlude' : ''}`}
			offset={offset}
			onClick={() => props.jumpToTime(props.line.time + 50)}
			onContextMenu={(e) => {
				e.preventDefault();
				if (props.line.isInterlude || !props.line.originalLyric) return;
				let all = props.line.originalLyric;
				if (props.showRomaji && props.line.romanLyric) all += '\n' + props.line.romanLyric;
				if (props.showTranslation && props.line.translatedLyric) all += '\n' + props.line.translatedLyric;
				const items = [
					{
						label: '复制该句歌词',
						callback: () => {
							copyTextToClipboard(all);
						}
					},
				];
				if (props.line.romanLyric || props.line.translatedLyric) {
					items.push({
						divider: true
					});
					items.push({
						label: '复制原文',
						callback: () => {
							copyTextToClipboard(props.line.originalLyric);
						}
					});
					if (props.line.romanLyric) {
						items.push({
							label: '复制罗马音',
							callback: () => {
								copyTextToClipboard(props.line.romanLyric);
							}
						});
					}
					if (props.line.translatedLyric) {
						items.push({
							label: '复制翻译',
							callback: () => {
								copyTextToClipboard(props.line.translatedLyric);
							}
						});
					}
				}
				showContextMenu(e.clientX, e.clientY, items);
			}}
			>
			{karaoke && <div className="rnp-lyrics-line-karaoke" ref={karaokeLineRef}>
				{props.line.dynamicLyric.map((word, index) => {
					const style = getKaraokeAnimation(word);
					return <div
						key={`${props.karaokeAnimation} ${index}`}
						className={`rnp-karaoke-word ${word?.isCJK ? 'is-cjk' : ''} ${word?.endsWithSpace ? 'end-with-space' : ''}`}
						style={style}>
							<span>{word.word}</span>
							{
								props.karaokeAnimation == 'slide' && <span className="rnp-karaoke-word-filler" style={style}>{word.word}</span>
							}
					</div>
				})}
			</div> }
			{ !karaoke && props.line.originalLyric && <div className="rnp-lyrics-line-original">
				{ props.line.originalLyric }
			</div> }
			{ props.line.romanLyric && props.showRomaji && <div className="rnp-lyrics-line-romaji">
				{ props.line.romanLyric }
			</div> }
			{ props.line.translatedLyric && props.showTranslation && <div className="rnp-lyrics-line-translated">
				{ props.line.translatedLyric }
			</div> }
			{ props.line.isInterlude && <Interlude
				id={props.id}
				line={props.line}
				active={offset === 0}
				currentTime={props.currentTime}
				seekCounter={props.seekCounter}
				playState={props.playState}
			/> }
		</div>
	)
});

function useRefresh(ref, active, seekCounter, mode) {
	const prior = useRef(null);
	useLayoutEffect(() => {
		const node = ref.current;
		const last = prior.current;
		prior.current = { node, mode, seekCounter };
		// Normal line changes already have an idle DOM state to transition from.
		if (!active || !node || (last?.node === node && last.mode === mode &&
			last.seekCounter === seekCounter)) return;
		node.classList.add('force-refresh');
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => node.classList.remove('force-refresh'));
		});
		return () => {
			cancelAnimationFrame(frame);
			node.classList.remove('force-refresh');
		};
	}, [active, ref, seekCounter, mode]);
}

function Interlude(props) {
	const dotContainerRef = useRef(null);

	const dotCount = 3;
	const perDotTime = parseInt(props.line.duration / dotCount);
	const dots = [];
	for (let i = 0; i < dotCount; i++) {
		dots.push({
			time: props.line.time + perDotTime * i,
			duration: perDotTime,
		});
	}
	const dotAnimation = (dot) => {
		if (!props.active){
			return {
				transitionDuration: `200ms`,
				transitionDelay: `0ms`,
			};
		}
		if (props.playState == false && dot.time + dot.duration - props.currentTime > 0) {
			return {
				transitionDuration: `0s`,
				transitionDelay: `0ms`,
				opacity: Math.max(0.2 + 0.7 * (props.currentTime - dot.time) / dot.duration, 0.2),
				transform: `scale(${Math.max(0.9 + 0.1 * (props.currentTime - dot.time) / dot.duration * 2, 0.8)})`
			};
		}
		return {
			transitionDuration: `${dot.duration}ms, ${dot.duration + 150}ms`,
			transitionDelay: `${dot.time - props.currentTime}ms`
		};
	};
	useRefresh(dotContainerRef, props.active, props.seekCounter);
	return (
		<div className={`rnp-interlude-inner ${props.active && props.playState ? '' : 'pause-breath'}`} ref={dotContainerRef}>
			{dots.map((dot, index) => {
				return <div
					key={index}
					className="rnp-interlude-dot"
					style={dotAnimation(dot)}
				/>
			})}
		</div>
	)
}

const Contributors = React.memo(function Contributors({ contributors }) {
	return (
		<div className="rnp-contributors">
			<div className="rnp-contributors-inner">
				{
					(contributors?.roles ?? []).map((role, index) => {
						return <Artist key={index} role={role} />
					})
				}
				<Contributor text="歌词贡献者" user={contributors?.original} />
				<Contributor text="翻译贡献者" user={contributors?.translation} />
				<Contributor text="歌词来源" user={contributors?.lyricSource} />
			</div>
		</div>
	);
});

function Artist(props) {
	if (!props.role) {
		return null;
	}
	return (
		<div className="rnp-contributor rnp-contributor-artist">
			<span>{props.role.roleName}: </span>
			{
				props.role.artistMetaList.map((artist, index) => {
					return (
						<React.Fragment key={index}>
							{
								artist.artistId ?
								<a className="rnp-contributor-artist" href={`#/m/artist/?id=${artist.artistId}`}>
									{artist.artistName}
								</a> :
								<span className="rnp-contributor-artist">
									{artist.artistName}
								</span>
							}
							{index < props.role.artistMetaList.length - 1 && <span>, </span>}
						</React.Fragment>
					);
				})
			}
		</div>
	);
}
function Contributor(props) {
	if (!props.user) {
		return null;
	}
	return (
		<div className="rnp-contributor rnp-contributor-lyrics">
			<span>{props.text}: </span>
			{
				props?.user?.userid ?
				<a className="rnp-contributor-user" href={`#/m/personal/?uid=${props.user.userid}`}>
					{props.user.name}
				</a> :
				<span className="rnp-contributor-user">
					{props.user.name}
				</span>
			}
		</div>
	);
}
const Scrollbar = React.memo(function Scrollbar(props) {
	const scrollbarRef = useRef(null);
	const thumbRef = useRef(null);
	const { nonInterludeToAll, scrollingFocusOnLine, exitScrollingModeSoon, containerHeight } = props;
	const total = nonInterludeToAll.length;
	const height = Math.max(containerHeight / Math.max(1, total), 30);
	const step = total > 1 ? Math.max(0, containerHeight - height) / (total - 1) : 0;
	const line = props.scrollingMode ? props.scrollingFocusLine : props.currentLine;
	const index = props.allToNonInterlude[line] ?? Math.max(0, total - 1);

	useEffect(() => {
		if (!step || props.overviewMode) return;
		const thumb = thumbRef.current;
		let startX, startY, trackTop, last, target, raf = null;
		const commit = () => {
			raf = null;
			if (target !== last) {
				last = target;
				scrollingFocusOnLine(nonInterludeToAll[target]);
			}
		};
		const move = e => {
			const y = Math.abs(e.clientX - startX) > 300 ? startY : e.clientY;
			target = Math.max(0, Math.min(Math.round((y - trackTop) / step), total - 1));
			if (raf === null) raf = requestAnimationFrame(commit);
		};
		const detach = () => {
			cancelAnimationFrame(raf);
			raf = null;
			thumb.classList.remove('dragging');
			document.removeEventListener('mousemove', move);
			document.removeEventListener('mouseup', up);
			window.removeEventListener('blur', cancel);
			window.removeEventListener('resize', cancel);
			document.removeEventListener('pointercancel', cancel);
		};
		const cancel = () => {
			detach();
			props.stopScrolling();
		};
		const up = () => {
			if (raf !== null) {
				cancelAnimationFrame(raf);
				commit();
			}
			detach();
			exitScrollingModeSoon();
		};
		const down = e => {
			trackTop = scrollbarRef.current.getBoundingClientRect().top + e.offsetY;
			startX = e.clientX;
			startY = e.clientY;
			last = null;
			thumb.classList.add('dragging');
			document.addEventListener('mousemove', move);
			document.addEventListener('mouseup', up);
			window.addEventListener('blur', cancel);
			window.addEventListener('resize', cancel);
			document.addEventListener('pointercancel', cancel);
		};
		thumb.addEventListener('mousedown', down);
		return () => {
			thumb.removeEventListener('mousedown', down);
			if (thumb.classList.contains('dragging')) cancel();
			else detach();
		};
	}, [step, total, nonInterludeToAll, scrollingFocusOnLine, exitScrollingModeSoon, props.overviewMode, props.stopScrolling]);

	return (
		<div className={`rnp-lyrics-scrollbar ${props.overviewMode ? 'overview-mode-hide' : ''}`} ref={scrollbarRef}>
			<div className={`rnp-lyrics-scrollbar-thumb ${total > 1 ? '' : 'no-scroll'}`}
				ref={thumbRef} style={{ height, transform: `translateY(${index * step}px)` }} />
		</div>
	);
});

const LyricOverview = React.memo(function LyricOverview(props) {
	useEffect(() => {
		const container = props.overviewContainerRef.current;
		let selecting = false;
		const onWheel = () => {
			props.setOverviewModeScrolling(true);
			if (!selecting) props.exitOverviewModeScrollingSoon();
		};
		const onMouseDown = (e) => {
			if (e.button != 0) return;
			const line = e.target.closest('.rnp-lyrics-overview-line');
			if (!line) return;
			selecting = true;
			props.cancelScrollTimeout();
			props.setOverviewModeScrolling(true);
			document.addEventListener('mouseup', onMouseUp);
		};
		const onMouseUp = (e) => {
			if (!selecting) return;
			selecting = false;
			props.setOverviewModeScrolling(true);
			props.exitOverviewModeScrollingSoon();
			document.removeEventListener('mouseup', onMouseUp);
		};
		container.addEventListener('wheel', onWheel);
		container.addEventListener('mousedown', onMouseDown);
		return () => {
			container.removeEventListener('wheel', onWheel);
			container.removeEventListener('mousedown', onMouseDown);
			document.removeEventListener('mouseup', onMouseUp);
		};
	}, []);

	return (
		<div className="rnp-lyrics rnp-lyrics-overview-container" ref={props.overviewContainerRef}>
			<div className="rnp-lyrics-overview">
				{
					props.isUnsynced && <div className="rnp-lyrics-overview-line unsynced-indicator">
						歌词暂不支持滚动
					</div>
				}
				{props.lyrics.map((line, index) => {
					return !(props.isUnsynced && index == 0) && <div
						key={index}
						className={`
							rnp-lyrics-overview-line
							${index == props.currentLine ? 'current' : ''}
							${index < props.currentLine ? 'passed' : ''}
							${line.isInterlude ? 'interlude' : ''}
						`}
						onContextMenu={(e) => {
							e.preventDefault();
							if (props.isUnsynced) return;
							props.jumpToTime(line.time + 50);
							props.exitOverviewModeScrollingSoon(0);
						}}>
							{ !line.isInterlude && <div className="rnp-lyrics-overview-line-original">{line.originalLyric}</div> }
							{ line.romanLyric && props.showRomaji && <div className="rnp-lyrics-overview-line-romaji">{line.romanLyric}</div> }
							{ line.translatedLyric && props.showTranslation && <div className="rnp-lyrics-overview-line-translation">{line.translatedLyric}</div> }
					</div>
				})}
			</div>
		</div>
	);
});
