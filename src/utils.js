// All selectors must be ready together. Resolve against the owning page only.
export const waitForElement = (selector, fun, { root = document, signal } = {}) => {
	const selectors = selector.split(',').map(s => s.trim());
	let observer;
	const cancel = () => {
		observer?.disconnect();
		signal?.removeEventListener('abort', cancel);
	};
	const check = () => {
		const nodes = selectors.map(s => root.querySelector(s));
		if (nodes.includes(null)) return false;
		cancel();
		for (const node of nodes) {
			if (signal?.aborted) break;
			fun(node);
		}
		return true;
	};
	if (!signal?.aborted && !check()) {
		observer = new MutationObserver(check);
		observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'id'] });
		signal?.addEventListener('abort', cancel, { once: true });
	}
	return cancel;
};

// Watch only the ancestor chain once bound, so playback mutations elsewhere
// in the document do not cause repeated selector scans.
export function watchElement(selector, mount, { root = document, intact } = {}) {
	let target, dispose, stopped = false;
	const observer = new MutationObserver(sync);
	function sync() {
		if (stopped) return;
		const next = selector ? root.querySelector(selector) : root;
		if (next === target && (!next || !intact || intact(next))) return;
		observer.disconnect();
		dispose?.();
		target = next;
		dispose = next ? mount(next) : null;
		if (!next) {
			observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'class'] });
			return;
		}
		if (intact) observer.observe(next, { childList: true });
		for (let parent = next.parentNode; parent && next !== root; parent = parent.parentNode) {
			observer.observe(parent, { childList: true });
			if (parent === root) break;
		}
	}
	sync();
	return () => {
		stopped = true;
		observer.disconnect();
		dispose?.();
	};
}

export const waitForElementAsync = (selector, options = {}) => new Promise((resolve, reject) => {
	const { signal } = options;
	const abort = () => reject(new DOMException('Cancelled', 'AbortError'));
	if (signal?.aborted) return abort();
	signal?.addEventListener('abort', abort, { once: true });
	waitForElement(selector, node => {
		signal?.removeEventListener('abort', abort);
		resolve(node);
	}, options);
});

export const setVariable = (node, name, value) => {
	const next = String(value);
	if (node.style.getPropertyValue(name) !== next) node.style.setProperty(name, next);
};

// Share the host image's load/src observer across the accent, shadow and background.
const coverSubscriptions = new WeakMap();
export const watchCover = (image, callback, onLoading) => {
	let entry = coverSubscriptions.get(image);
	if (!entry) {
		const listeners = new Set();
		const update = () => {
			const url = image.currentSrc || image.src;
			const loaded = image.complete && image.naturalWidth && image.naturalHeight && url;
			for (const listener of listeners) {
				listener.onLoading?.(!image.complete);
				if (!image.complete) continue;
				const next = loaded ? url : '';
				if (listener.url === next) continue;
				listener.url = next;
				listener.callback(next, image);
			}
		};
		const observer = new MutationObserver(update);
		observer.observe(image, { attributes: true, attributeFilter: ['src', 'srcset'] });
		image.addEventListener('load', update);
		image.addEventListener('error', update);
		entry = { listeners, observer, update };
		coverSubscriptions.set(image, entry);
	}
	const listener = { callback, onLoading };
	entry.listeners.add(listener);
	entry.update();
	return () => {
		if (!entry.listeners.delete(listener) || entry.listeners.size) return;
		entry.observer.disconnect();
		image.removeEventListener('load', entry.update);
		image.removeEventListener('error', entry.update);
		coverSubscriptions.delete(image);
	};
};

const settingName = option => option.replace(/-fm$/, '').replace(/^lyric-rotate-curvature$/, 'rotate-curvature');
const prefix = 'refined-now-playing-';
export const getSetting = (option, defaultValue = '') => {
	const name = settingName(option);
	let value = localStorage.getItem(prefix + name);
	if (value == null && name === 'rotate-curvature') value = localStorage.getItem(prefix + 'lyric-rotate-curvature');
	if (!value) value = defaultValue;
	if (value === 'true') return true;
	if (value === 'false') return false;
	return value;
};
export const setSetting = (option, value) => {
	const name = settingName(option);
	localStorage.setItem(prefix + name, value);
	if (name === 'rotate-curvature') localStorage.setItem(prefix + 'lyric-rotate-curvature', value);
	document.dispatchEvent(new CustomEvent('rnp-setting-changed', { detail: { name, value } }));
};
export const chunk = (input, size) => {
	if (!Number.isInteger(size) || size <= 0) throw new RangeError('Invalid chunk size');
	const result = [];
	for (let i = 0; i < input.length; i += size) {
		const group = [];
		for (let j = i; j < input.length && j < i + size; j++) group.push(input[j]);
		result.push(group);
	}
	return result;
};
export const copyTextToClipboard = (text) => {
	const textarea = document.createElement('textarea');
	textarea.style.position = 'fixed';
	textarea.style.top = '0';
	textarea.style.left = '0';
	textarea.style.opacity = '0';
	textarea.style.pointerEvents = 'none';
	textarea.value = text;
	document.body.appendChild(textarea);
	textarea.select();
	document.execCommand('copy', true);
	document.body.removeChild(textarea);
}
export const cyrb53 = (str, seed = 0) => {
	let h1 = 0xdeadbeef ^ seed,
		h2 = 0x41c6ce57 ^ seed;
	for (let i = 0, ch; i < str.length; i++) {
		ch = str.charCodeAt(i);
		h1 = Math.imul(h1 ^ ch, 2654435761);
		h2 = Math.imul(h2 ^ ch, 1597334677);
	}

	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

	return 4294967296 * (2097151 & h2) + (h1 >>> 0);
};
