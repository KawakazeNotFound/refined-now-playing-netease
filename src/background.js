import './background.scss';
import { colorsForCover, getGradientFromPalette, getGradientStops } from './color-utils';
import { getSetting, watchCover, setVariable } from './utils';
import ColorThief from 'colorthief';

const { useState, useEffect, useRef, useLayoutEffect } = React;
const colorThief = new ColorThief();
export const fluidRates = [5, 10, 30, 60, Infinity];
let filterSerial = 0;

function observeFM(container, onCover) {
	let current, unsubscribe;
	const sync = () => {
		const next = container.querySelector('.cvr.j-curr img');
		if (next === current) return;
		unsubscribe?.();
		current = next;
		if (!next) return;
		unsubscribe = watchCover(next, (url, img) => {
			if (img !== current || !container.contains(img) ||
				!img.closest('.cvr.j-curr')) return;
			onCover(url, img);
		});
	};
	const observer = new MutationObserver(sync);
	observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
	sync();
	return () => {
		observer.disconnect();
		unsubscribe?.();
	};
}

export function Background({ image, isFM = false, imageChangedCallback, type: initialType, isActive }) {
	const [type, setType] = useState(initialType ?? 'blur');
	const [url, setUrl] = useState('');
	const [active, setActive] = useState(isActive);
	const [staticFluid, setStaticFluid] = useState(() => getSetting('static-fluid', false));
	const [rate, setRate] = useState(() => fluidRates[getSetting('fluid-max-framerate', 4)] ?? Infinity);

	useLayoutEffect(() => {
		const onType = e => setType(e.detail.type ?? 'blur');
		const onStatic = e => setStaticFluid(e.detail ?? false);
		const onRate = e => setRate(e.detail);
		const onPage = e => {
			if (e.detail.isFM === isFM) setActive(isActive());
		};
		document.addEventListener('rnp-background-type', onType);
		document.addEventListener('rnp-static-fluid', onStatic);
		document.addEventListener('rnp-fluid-rate', onRate);
		document.addEventListener('rnp-page-state', onPage);
		setActive(isActive());
		return () => {
			document.removeEventListener('rnp-background-type', onType);
			document.removeEventListener('rnp-static-fluid', onStatic);
			document.removeEventListener('rnp-fluid-rate', onRate);
			document.removeEventListener('rnp-page-state', onPage);
		};
	}, [isFM, isActive]);

	useEffect(() => {
		const onCover = (src, img) => {
			setUrl(src);
			imageChangedCallback?.(src ? img : null);
		};
		return isFM ? observeFM(image, onCover) : watchCover(image, onCover);
	}, [image, isFM, imageChangedCallback]);

	switch (type) {
		case 'blur': return <BlurBackground url={url} />;
		case 'gradient': return <GradientBackground key={!!url} url={url} active={active} />;
		case 'fluid': return <FluidBackground key={!!url} url={url} active={active} isFM={isFM} staticFluid={staticFluid} rate={rate} />;
		case 'solid': return <div className="rnp-background-solid" />;
		case 'none': return <div className="rnp-background-none" />;
		default: return null;
	}
}

function BlurBackground({ url }) {
	const ref = useRef();
	useEffect(() => {
		if (!url) {
			ref.current.style.backgroundImage = '';
			return;
		}
		ref.current.style.backgroundImage = `url(${JSON.stringify(url)})`;
		ref.current.style.transition = 'background-image 1.5s ease';
	}, [url]);
	return <div ref={ref} className="rnp-background-blur" />;
}

// Invalidate the previous load before a changed URL can paint into the new view.
function useCoverImage(url, draw) {
	const revision = useRef(0);
	useLayoutEffect(() => {
		if (!url) return;
		const key = ++revision.current;
		const image = new Image();
		image.crossOrigin = 'Anonymous';
		const release = () => {
			image.onload = null;
			image.onerror = null;
		};
		image.onload = () => {
			release();
			if (key !== revision.current || !image.naturalWidth || !image.naturalHeight) return;
			draw(image, url);
		};
		image.onerror = release;
		image.src = url;
		return () => {
			revision.current++;
			release();
		};
	}, [url, draw]);
}

const fallbackGradient = { gradient: 'linear-gradient(-45deg, #666, #fff)', stops: ['#666', '#fff'] };

function GradientBackground({ url, active }) {
	const [colors, setColors] = useState(fallbackGradient);
	const layer = useRef();
	const stripe = useRef();
	const cached = url && colorsForCover(url);
	const draw = React.useCallback((image, src) => {
		const entry = colorsForCover(src);
		try {
			if (!entry.gradient) {
				entry.palette = colorThief.getPalette(image);
				entry.stops = getGradientStops(entry.palette);
				entry.gradient = getGradientFromPalette(entry.palette, entry.stops);
			}
			setColors(entry);
		} catch (error) {
			console.warn('RNP gradient unavailable', error);
		}
	}, []);
	useCoverImage(cached?.gradient ? '' : url, draw);
	const { gradient, stops } = cached?.gradient ? cached : colors;

	useLayoutEffect(() => {
		// A -45° gradient depends only on x+y. Project the four original
		// background positions onto that axis and stretch a one-row texture.
		const canvas = stripe.current;
		const container = layer.current;
		const update = (width, height) => {
			if (!width || !height) return;
			const x = width * Math.SQRT1_2, y = height * Math.SQRT1_2;
			const length = 4 * (x + y);
			canvas.width = Math.min(8192, Math.ceil(length * window.devicePixelRatio));
			const ctx = canvas.getContext('2d');
			if (!ctx) return;
			const fill = ctx.createLinearGradient(canvas.width, 0, 0, 0);
			stops.forEach((color, i) => fill.addColorStop(i / (stops.length - 1), color));
			ctx.fillStyle = fill;
			ctx.fillRect(0, 0, canvas.width, 1);
			canvas.style.width = `${length}px`;
			setVariable(canvas, '--rnp-gradient-x', `${-3 * x}px`);
			setVariable(canvas, '--rnp-gradient-y', `${-3 * y}px`);
			setVariable(canvas, '--rnp-stripe-start', `${-x - 1}px`);
			setVariable(canvas, '--rnp-stripe-scale', x + y + 2);
			container.classList.add('rnp-gradient-ready');
		};
		const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width, entry.contentRect.height));
		observer.observe(container);
		return () => observer.disconnect();
	}, [stops]);

	return (
		<div ref={layer} className="rnp-background-gradient" style={{ '--rnp-gradient': gradient }}>
			<canvas ref={stripe} height="1" style={{ animationPlayState: active ? 'running' : 'paused' }} />
		</div>
	);
}

// The rolling window belongs to one song, including all state used by the
// registered callback. Keep processing samples between frames for smoothing.
function volumeResponse(initialScale) {
	// Keep the same precision as the incoming levels when testing min/max ties.
	const samples = new Float64Array(100);
	const maxima = [], minima = [];
	let count = 0, scale = initialScale;
	return value => {
		const i = count++;
		if (maxima[0] <= i - 100) maxima.shift();
		if (minima[0] <= i - 100) minima.shift();
		samples[i % 100] = value;
		while (maxima.length && samples[maxima[maxima.length - 1] % 100] <= value) maxima.pop();
		while (minima.length && samples[minima[minima.length - 1] % 100] >= value) minima.pop();
		maxima.push(i);
		minima.push(i);
		if (count <= 100) return scale = 400 - value * 200;
		const min = samples[minima[0] % 100], max = samples[maxima[0] % 100];
		const p = max === min ? 1 / 3 : (value - min) / (max - min);
		const eased = p < 0.5 ? 16 * p ** 5 : 1 - (2 - 2 * p) ** 5 / 2;
		scale += (500 - eased * 300 - scale) * 0.1;
		return scale;
	};
}

function startAudioResponse(target, rate, response) {
	const frontend = loadedPlugins.LibFrontendPlay;
	const analyserNow = () => frontend?.enabled && typeof frontend.currentAudioAnalyser?.getFloatFrequencyData === 'function'
		? frontend.currentAudioAnalyser : null;
	const canUseVolume = typeof registerAudioLevelCallback === 'function' &&
		typeof unregisterAudioLevelCallback === 'function';
	let useVolume = false;
	const interval = 1000 / rate;
	let frame = null, timer = null, next = 0, stopped = false;
	let previous = Number(target.getAttribute('scale')), pending = previous;
	let data;
	const request = () => {
		timer = null;
		if (!stopped) frame = requestAnimationFrame(tick);
	};
	const schedule = () => {
		if (stopped || frame !== null || timer !== null) return;
		const delay = next - performance.now();
		if (delay > 20) timer = setTimeout(request, delay - 12);
		else request();
	};
	const tick = time => {
		frame = null;
		if (stopped) return;
		if (time + 0.1 < next) return schedule();
		if (interval) {
			if (!next || time - next >= interval) next = time;
			next += interval;
		}
		if (!useVolume) {
			const analyser = analyserNow();
			if (analyser) {
				const size = Math.min(1024, analyser.frequencyBinCount || 1024);
				if (data?.length !== size) data = new Float32Array(size);
				analyser.getFloatFrequencyData(data);
				let max = -Infinity;
				for (let i = 0; i < data.length; i++) if (data[i] > max) max = data[i];
				const percentage = Math.pow(1.3, max / 20) * 2 - 1;
				pending = Math.min(600, Math.max(200, 800 - percentage * 800));
				schedule();
			} else {
				selectSource();
			}
		}
		if (previous !== pending && Number.isFinite(pending)) {
			target.setAttribute('scale', pending);
			previous = pending;
		}
	};
	const onVolume = value => {
		if (stopped) return;
		pending = response(value);
		schedule();
	};
	const selectSource = () => {
		if (stopped) return;
		if (analyserNow()) {
			if (useVolume) unregisterAudioLevelCallback(onVolume);
			useVolume = false;
			schedule();
		} else if (canUseVolume && !useVolume) {
			useVolume = true;
			registerAudioLevelCallback(onVolume);
		}
	};
	frontend?.addEventListener?.('updateCurrentAudioPlayer', selectSource);
	selectSource();
	return () => {
		stopped = true;
		frontend?.removeEventListener?.('updateCurrentAudioPlayer', selectSource);
		if (frame !== null) cancelAnimationFrame(frame);
		if (timer !== null) clearTimeout(timer);
		if (useVolume) unregisterAudioLevelCallback(onVolume);
	};
}

function FluidBackground({ url, active, isFM, staticFluid, rate }) {
	const container = useRef();
	const noise = useRef();
	const displacement = useRef();
	const [filterId] = useState(() => `fluid-filter-${isFM ? 'fm' : 'track'}-${++filterSerial}`);
	const playingNow = () => !!document.querySelector(isFM ? '.m-player-fm .btnp' : '#main-player .btnp')
		?.classList.contains('btnp-pause');
	const [playing, setPlaying] = useState(playingNow);
	const [songId, setSongId] = useState(null);
	const running = active && playing && !staticFluid;

	useLayoutEffect(() => {
		if (!active) return;
		const onPlayState = id => {
			setPlaying(playingNow());
			setSongId(id);
		};
		setPlaying(playingNow());
		legacyNativeCmder.appendRegisterCall('PlayState', 'audioplayer', onPlayState);
		return () => legacyNativeCmder.removeRegisterCall('PlayState', 'audioplayer', onPlayState);
	}, [active, isFM]);

	const response = React.useMemo(() => volumeResponse(400), [songId, url]);
	useLayoutEffect(() => {
		if (!running || !displacement.current) return;
		return startAudioResponse(displacement.current, rate, response);
	}, [running, rate, response]);

	const draw = React.useCallback(image => {
		const w = image.naturalWidth / 2, h = image.naturalHeight / 2;
		const rect = container.current;
		Array.from(rect.children).forEach((canvas, i) => {
			const ctx = canvas.getContext('2d');
			ctx.filter = 'blur(5px)';
			ctx.drawImage(image, (i % 2) * w, (i >> 1) * h, w, h, 0, 0, 100, 100);
		});
		noise.current.setAttribute('seed', Math.floor(Math.random() * 1000));
		setVariable(rect, '--fluid-container-delay', `-${Math.floor(Math.random() * 150)}s`);
		setVariable(rect, '--fluid-block-delay', `-${Math.floor(Math.random() * 60)}s`);
	}, []);
	useCoverImage(url, draw);

	useLayoutEffect(() => {
		const rect = container.current;
		const observer = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			if (!width || !height) return;
			setVariable(rect, '--fluid-half-width', `${width / 2}px`);
			setVariable(rect, '--fluid-half-height', `${height / 2}px`);
			setVariable(rect, '--fluid-size', `${Math.max(width, height) * 0.707}px`);
		});
		observer.observe(document.body);
		return () => observer.disconnect();
	}, []);

	return (
		<>
			<svg width="0" height="0" style={{ position: 'absolute' }}>
				<filter id={filterId} x="-20%" y="-20%" width="140%" height="140%" filterUnits="objectBoundingBox" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
					<feTurbulence ref={noise} type="fractalNoise" baseFrequency="0.005" numOctaves="1" seed="0" />
					<feDisplacementMap key={String(staticFluid)} ref={displacement} in="SourceGraphic" scale="400" />
				</filter>
			</svg>
			<div className="rnp-background-fluid" style={{ backgroundImage: url ? `url(${JSON.stringify(url)})` : undefined }}>
				<div className={`rnp-background-fluid-rect${running ? '' : ' paused'}`}
					ref={container} style={{ '--rnp-fluid-filter': `url(#${filterId})` }}>
					{[1, 2, 3, 4].map(id => (
						<canvas key={id} className="rnp-background-fluid-canvas" canvasID={id} width="100" height="100" />
					))}
				</div>
			</div>
		</>
	);
}
