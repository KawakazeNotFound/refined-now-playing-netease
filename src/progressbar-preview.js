import './progressbar-preview.scss';
import { getPlayback, subscribePlayback } from './lyric-provider.js';
import { getSetting } from './utils.js';
import { upperBoundTime } from './liblyric/index.ts';

if (getSetting('enable-progressbar-preview', true)) document.body.classList.add('enable-progressbar-preview');

const { useLayoutEffect, useRef, useState } = React;

function formatTime(time) {
	const h = Math.floor(time / 3600);
	const m = Math.floor((time - h * 3600) / 60);
	const s = Math.floor(time - h * 3600 - m * 60);
	return `${h ? `${h}:` : ''}${m < 10 ? `0${m}` : m}:${s < 10 ? `0${s}` : s}`;
}
function prepare(rows) {
	if (!rows || rows.length < 2 || rows[0]?.unsynced ||
		(rows.length <= 10 && rows.some(row => row.originalLyric?.includes('纯音乐')))) return null;
	const counts = new Uint32Array(rows.length);
	let count = 0;
	rows.forEach((row, i) => {
		if (row.originalLyric) count++;
		counts[i] = count;
	});
	return { rows, counts, count };
}

const clamp = value => Math.max(0, Math.min(1, value));
function previewAt(data, total, x, rect) {
	if (!data || !(total > 0) || !Number.isFinite(total) || !(rect.width > 0)) return null;
	const time = total * clamp((x - rect.left) / rect.width);
	const index = Math.max(0, upperBoundTime(data.rows, time) - 1);
	const line = data.rows[index];
	if (!line || (index === data.rows.length - 1 && line.duration && time > line.time + line.duration + 500)) return null;
	const duration = line.duration || total - line.time;
	return {
		line, index, total, time, number: Math.max(1, data.counts[index]), count: data.count,
		progress: duration > 0 ? clamp((time - line.time) / duration) : 0
	};
}

function paintProgress(view, bar, words) {
	const scale = view.progress;
	bar.style.transform = 'scaleX(' + scale + ')';
	// Compensate for horizontal scaling so the moving end stays round.
	bar.style.borderRadius = (scale ? 2.5 / scale : 2.5) + 'px / 2.5px';
	if (!words) return;
	view.line.dynamicLyric.forEach((word, i) => {
		const node = words.children[i];
		if (!node) return;
		const time = view.time - word.time;
		const current = word.duration > 0 && time >= 0 && time <= word.duration;
		node.classList.toggle('upcoming', time < 0);
		node.classList.toggle('current', current);
		if (current) node.style.webkitMaskPositionX = (100 * (1 - time / word.duration)) + '%';
	});
}

export function ProgressbarPreview({ dom, isFM = false }) {
	const boxRef = useRef(null);
	const barRef = useRef(null);
	const wordsRef = useRef(null);
	const pending = useRef(null);
	const [content, setContent] = useState(null);
	const committed = useRef(null);

	useLayoutEffect(() => {
		committed.current = content;
		if (content && pending.current?.line === content.line) {
			paintProgress(pending.current, barRef.current, wordsRef.current);
		}
	}, [content]);

	useLayoutEffect(() => {
		if (!dom) return;
		const box = boxRef.current;
		let fm, data, revision = 0, raf = null, hovering = false, x = 0;
		let width = 0, height = 0, anchor = null;
		const currentSession = () => {
			if (!fm?.isConnected) fm = document.querySelector('.m-player-fm');
			return (!!fm && !fm.classList.contains('f-dn')) === isFM;
		};
		const hide = () => {
			anchor = pending.current = null;
			box.classList.add('invisible');
			cancelAnimationFrame(raf);
			raf = null;
		};
		const position = () => {
			if (!anchor || !width || !height) return;
			const left = Math.max(0, Math.min(anchor.x - width / 2, anchor.limit - width));
			box.style.transform = `translate3d(${left}px, ${Math.max(0, anchor.top - height - 5)}px, 0)`;
			box.classList.remove('invisible');
		};
		const resize = new ResizeObserver(([entry]) => {
			const border = entry.borderBoxSize?.[0];
			width = border?.inlineSize ?? entry.contentRect.width + 30;
			height = border?.blockSize ?? entry.contentRect.height + 20;
			position();
		});
		resize.observe(box);

		const draw = () => {
			raf = null;
			const player = dom.closest(isFM ? '.m-player-fm' : '#main-player');
			const lengthMs = getPlayback().duration;
			if (!player || !hovering || !data || !lengthMs || !currentSession() ||
				!document.body.classList.contains('enable-progressbar-preview') ||
				player?.getAttribute('data-log')?.includes('"s_ctype":"voice"')) return hide();

			// Read the moving host bar once. Box dimensions come from ResizeObserver.
			const rect = dom.getBoundingClientRect();
			const limit = window.innerWidth;
			const view = previewAt(data, lengthMs, x, rect);
			if (!view) return hide();
			anchor = { x, top: rect.top, limit };
			view.revision = revision;
			pending.current = view;
			const old = committed.current;
			if (!old || old.revision !== revision || old.line !== view.line || old.index !== view.index || old.total !== view.total ||
				old.number !== view.number || old.count !== view.count) {
				setContent(view);
			} else {
				paintProgress(view, barRef.current, wordsRef.current);
			}
			position();
		};
		const schedule = () => {
			if (hovering && raf === null) raf = requestAnimationFrame(draw);
		};
		const update = detail => {
			revision++;
			data = !currentSession() || detail?.unsynced ? null : prepare(detail?.lyrics);
			if (!data) {
				hide();
				setContent(null);
			} else schedule();
		};
		const onLyrics = e => update(e.detail);
		const move = e => {
			x = e.clientX;
			if (!hovering) {
				hovering = true;
				if (currentSession() && window.currentLyrics?.lyrics !== data?.rows) update(window.currentLyrics);
			}
			schedule();
		};
		const leave = () => {
			hovering = false;
			hide();
		};
		const unsubscribe = subscribePlayback({ Load: () => update(window.currentLyrics) });
		document.addEventListener('lyrics-updated', onLyrics);
		update(window.currentLyrics);
		dom.addEventListener('mouseenter', move);
		dom.addEventListener('mousemove', move);
		dom.addEventListener('mouseleave', leave);
		window.addEventListener('resize', schedule);
		return () => {
			unsubscribe();
			resize.disconnect();
			leave();
			document.removeEventListener('lyrics-updated', onLyrics);
			dom.removeEventListener('mouseenter', move);
			dom.removeEventListener('mousemove', move);
			dom.removeEventListener('mouseleave', leave);
			window.removeEventListener('resize', schedule);
		};
	}, [dom, isFM]);

	const line = content?.line;
	return (
		<div ref={boxRef} className="progressbar-preview invisible">
			{line && <>
				{line.originalLyric && <div className="progressbar-preview-number">{content.number} / {content.count}</div>}
				{line.dynamicLyric?.length > 0 ? (
					<div className="progressbar-preview-line-karaoke" ref={wordsRef}>
						{line.dynamicLyric.map((word, i) => (
							<span key={i} className="progressbar-preview-line-karaoke-word">{word.word}</span>
						))}
					</div>
				) : <div className="progressbar-preview-line-original">{line.originalLyric || '♪'}</div>}
				{line.translatedLyric && <div className="progressbar-preview-line-translated">{line.translatedLyric}</div>}
				<div className="progressbar-preview-subprogressbar">
					<div className="progressbar-preview-subprogressbar-inner" ref={barRef} />
				</div>
				<div className="progressbar-preview-line-time">
					<div>{formatTime(line.time / 1000)}</div>
					<div>{formatTime((line.duration > 0 ? line.time + line.duration : content.total) / 1000)}</div>
				</div>
			</>}
		</div>
	);
}
