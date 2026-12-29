import './refined-control-bar.scss';
import { watchElement, getSetting, setSetting } from './utils.js';

const addPrefixZero = (num, len) => {
	num = num.toString();
	while (num.length < len) {
		num = '0' + num;
	}
	return num;
}
const timeToSeconds = (time) => {
	let seconds = 0;
	const parts = time.split(':');
	for (let i = 0; i < parts.length; i++) {
		seconds += parseInt(parts[i]) * Math.pow(60, parts.length - i - 1);
	}
	return seconds;
}
const secondsToTime = (seconds) => {
	const m = Math.floor(seconds / 60);
	const s = Math.floor(seconds % 60);
	return `${m}:${addPrefixZero(s, 2)}`;
}

function mountIndicator(player) {
	const existing = player.querySelector('#rnp-time-indicator');
	if (existing) return () => {};
	const indicator = document.createElement('div');
	indicator.id = 'rnp-time-indicator';
	indicator.style.cssText = 'opacity: 0; pointer-events: none;';
	indicator.innerHTML = '<span id="rnp-time-passed">0:00</span> / <span id="rnp-time-rest">0:00</span>';
	const passed = indicator.firstElementChild, rest = indicator.lastElementChild;
	player.appendChild(indicator);
	window.rnpTimeIndicator = getSetting('time-indicator', 'remain');

	let now, all, buttons = [], totalText, totalSeconds = 0;
	let frame = null, positionDirty = true, totalDirty = true, active = false;
	const schedule = () => {
		if (active && frame === null) frame = requestAnimationFrame(flush);
	};
	const reposition = () => {
		positionDirty = true;
		schedule();
	};
	const flush = () => {
		frame = null;
		if (!active) return;
		let right;
		if (positionDirty) {
			positionDirty = false;
			const button = buttons.find(node => node.childElementCount) || buttons[buttons.length - 1];
			if (button) right = parseInt(window.getComputedStyle(button).right) + button.clientWidth + 15;
		}
		if (totalDirty) {
			totalDirty = false;
			const value = all?.textContent.trim();
			if (value && value !== totalText) {
				totalText = value;
				totalSeconds = timeToSeconds(value);
			}
		}
		if (Number.isFinite(right) && indicator.style.right !== right + 'px') indicator.style.right = right + 'px';
		const elapsed = timeToSeconds(now?.textContent.trim() || '0');
		if (!Number.isFinite(elapsed) || !Number.isFinite(totalSeconds)) return;
		const leftText = secondsToTime(elapsed);
		const rightText = window.rnpTimeIndicator === 'remain'
			? '-' + secondsToTime(totalSeconds - elapsed) : secondsToTime(totalSeconds);
		if (passed.textContent !== leftText) passed.textContent = leftText;
		if (rest.textContent !== rightText) rest.textContent = rightText;
	};
	const toggle = () => {
		window.rnpTimeIndicator = window.rnpTimeIndicator === 'remain' ? 'total' : 'remain';
		setSetting('time-indicator', window.rnpTimeIndicator);
		schedule();
	};
	const timeObserver = new MutationObserver(records => {
		if (records.some(({ target }) => all?.contains(target))) totalDirty = true;
		schedule();
	});
	const resize = new ResizeObserver(reposition);
	const buttonObserver = new MutationObserver(reposition);
	const bind = () => {
		if (!active) return;
		timeObserver.disconnect();
		resize.disconnect();
		buttonObserver.disconnect();
		now = player.querySelector('time.now');
		all = player.querySelector('time.all');
		for (const node of [now, all]) {
			if (node) timeObserver.observe(node, { childList: true, subtree: true, characterData: true });
		}
		buttons = ['.brt', '.speed', '.audioEffect', '.spk'].map(s => player.querySelector(s)).filter(Boolean);
		for (const node of buttons) {
			resize.observe(node);
			buttonObserver.observe(node, { childList: true });
		}
		totalDirty = true;
		reposition();
	};
	const structure = new MutationObserver(records => {
		if (records.some(({ addedNodes, removedNodes }) => [...addedNodes, ...removedNodes].some(node =>
			node.nodeType === 1 && (node.matches('time, .brt, .speed, .audioEffect, .spk') ||
				node.querySelector('time, .brt, .speed, .audioEffect, .spk'))))) bind();
	});
	const update = () => {
		const classes = document.body.classList;
		const enabled = classes.contains('refined-control-bar') && classes.contains('mq-playing') && !classes.contains('material-you-theme');
		if (enabled === active) return;
		active = enabled;
		if (active) {
			structure.observe(player, { childList: true, subtree: true });
			bind();
		} else {
			structure.disconnect();
			timeObserver.disconnect();
			buttonObserver.disconnect();
			resize.disconnect();
		}
	};
	const mode = new MutationObserver(update);
	mode.observe(document.body, { attributes: true, attributeFilter: ['class'] });
	rest.addEventListener('click', toggle);
	window.addEventListener('resize', reposition);
	update();
	return () => {
		cancelAnimationFrame(frame);
		for (const observer of [timeObserver, resize, buttonObserver, structure, mode]) observer.disconnect();
		window.removeEventListener('resize', reposition);
		rest.removeEventListener('click', toggle);
		indicator.remove();
	};
}

let dispose;
function init() {
	if (dispose || document.body.classList.contains('material-you-theme') || ~~loadedPlugins.MaterialYouTheme || ~~loadedPlugins['ark-theme']) return;
	const cancel = watchElement('#main-player', mountIndicator, {
		intact: player => !!player.querySelector('#rnp-time-indicator')
	});
	dispose = () => {
		cancel();
		dispose = null;
	};
}
window.addEventListener('pagehide', () => dispose?.());
window.addEventListener('pageshow', init);
init();
