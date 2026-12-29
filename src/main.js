import './styles.scss';
import './exclusive-modes.scss';
import './FM.scss'
import './experimental.scss';
import settingsMenuHTML from './settings-menu.html';
import './settings-menu.scss';
import { argb2Rgb, rgb2Argb, colorsForCover } from './color-utils.js';
import { waitForElement, watchElement, watchCover, getSetting, setSetting, setVariable, copyTextToClipboard } from './utils.js';
import './refined-control-bar.js';
import { Background, fluidRates } from './background.js';
import { CoverShadow } from './cover-shadow.js';
import { Lyrics } from './lyrics.js';
import { themeFromSourceColor, QuantizerCelebi, Hct, Score } from "@importantimport/material-color-utilities";
import { compatibilityWizard, hijackFailureNoticeCheck } from './compatibility-check.js';
import { whatsNew } from './whats-new.js';
import { showContextMenu } from './context-menu.js';
import { MiniSongInfo } from './mini-song-info.js';
import { ProgressbarPreview } from './progressbar-preview.js';
import { mountFontSettings } from './font-settings.js';
import './material-you-compatibility.scss';

const updateAccentColor = (name, argb, isFM = false) => {
	const [r, g, b] = argb2Rgb(argb);
	if (isFM) {
		setVariable(document.body, `--${name}-fm`, `rgb(${r}, ${g}, ${b})`);
		setVariable(document.body, `--${name}-rgb-fm`, `${r}, ${g}, ${b}`);
		return;
	}
	setVariable(document.body, `--${name}`, `rgb(${r}, ${g}, ${b})`);
	setVariable(document.body, `--${name}-rgb`, `${r}, ${g}, ${b}`);
}

const useGreyAccentColor = (isFM = false) => {
	updateAccentColor('rnp-accent-color-dark', rgb2Argb(150, 150, 150), isFM);
	updateAccentColor('rnp-accent-color-on-primary-dark', rgb2Argb(10, 10, 10), isFM);
	updateAccentColor('rnp-accent-color-shade-1-dark', rgb2Argb(210, 210, 210), isFM);
	updateAccentColor('rnp-accent-color-shade-2-dark', rgb2Argb(255, 255, 255), isFM);
	updateAccentColor('rnp-accent-color-bg-dark', rgb2Argb(50, 50, 50), isFM);

	updateAccentColor('rnp-accent-color-light', rgb2Argb(120, 120, 120), isFM);
	updateAccentColor('rnp-accent-color-on-primary-light', rgb2Argb(250, 250, 250), isFM);
	updateAccentColor('rnp-accent-color-shade-1-light', rgb2Argb(40, 40, 40), isFM);
	updateAccentColor('rnp-accent-color-shade-2-light', rgb2Argb(20, 20, 20), isFM);
	updateAccentColor('rnp-accent-color-bg-light', rgb2Argb(190, 190, 190), isFM);
}

let sampleContext;
const toArgb = data => {
	const pixels = new Array(data.length / 4);
	for (let i = 0, j = 0; i < data.length; i += 4, j++) {
		pixels[j] = ((data[i + 3] << 24) | (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) >>> 0;
	}
	return pixels;
};

const analyzeCover = image => {
	if (!sampleContext) {
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 50;
		sampleContext = canvas.getContext('2d', { willReadFrequently: true });
	}
	const ctx = sampleContext;
	ctx.clearRect(0, 0, 50, 50);
	ctx.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight, 0, 0, 50, 50);
	const pixels = toArgb(ctx.getImageData(0, 0, 50, 50).data);
	const quantized = QuantizerCelebi.quantize(pixels, 128);
	const sorted = Array.from(quantized).sort((a, b) => b[1] - a[1]);
	const frequent = sorted.slice(0, 5).map(([argb]) => argb2Rgb(argb));
	if (frequent.every(rgb => Math.max(...rgb) - Math.min(...rgb) < 5)) return null;
	const [top] = Score.score(new Map(sorted.slice(0, 50)));
	return themeFromSourceColor(top);
};

const calcAccentColor = (image, isFM) => {
	if (!image) {
		currentThemes.set(isFM, null);
		return useGreyAccentColor(isFM);
	}
	const entry = colorsForCover(image.currentSrc || image.src);
	if (entry.theme === undefined) {
		try {
			entry.theme = analyzeCover(image);
		} catch (error) {
			// A tainted canvas cannot be reused for the next cover.
			sampleContext = null;
			console.warn('RNP cover analysis unavailable', error);
			return calcAccentColor(null, isFM);
		}
	}
	currentThemes.set(isFM, entry.theme);
	applyTheme(entry.theme, isFM);
};

const currentThemes = new Map();
const applyTheme = (theme, isFM) => {
	if (!theme) return useGreyAccentColor(isFM);
	const variant = window.accentColorVariant ?? 'primary';
	updateAccentColor('rnp-accent-color-dark', theme.schemes.dark[variant], isFM);
	updateAccentColor('rnp-accent-color-on-primary-dark', (Hct.from(theme.palettes[variant].hue, theme.palettes[variant].chroma, 20)).toInt(), isFM);
	updateAccentColor('rnp-accent-color-shade-1-dark', (Hct.from(theme.palettes[variant].hue, theme.palettes[variant].chroma, 80)).toInt(), isFM);
	updateAccentColor('rnp-accent-color-shade-2-dark', (Hct.from(theme.palettes[variant].hue, theme.palettes[variant].chroma, 90)).toInt(), isFM);
	updateAccentColor('rnp-accent-color-bg-dark', (Hct.from(theme.palettes.secondary.hue, theme.palettes.secondary.chroma, 20)).toInt(), isFM);

	updateAccentColor('rnp-accent-color-light', theme.schemes.light.onPrimaryContainer, isFM);
	updateAccentColor('rnp-accent-color-on-primary-light', (Hct.from(theme.palettes[variant].hue, theme.palettes[variant].chroma, 100)).toInt(), isFM);
	updateAccentColor('rnp-accent-color-shade-1-light', (Hct.from(theme.palettes[variant].hue, theme.palettes[variant].chroma, 25)).toInt(), isFM);
	updateAccentColor('rnp-accent-color-shade-2-light', (Hct.from(theme.palettes[variant].hue, theme.palettes[variant].chroma, 15)).toInt(), isFM);
	updateAccentColor('rnp-accent-color-bg-light', (Hct.from(theme.palettes.secondary.hue, theme.palettes.secondary.chroma, 90)).toInt(), isFM);
}

function prepareTitle(title) {
	const h1 = title.querySelector('h1');
	const name = h1?.querySelector('.name');
	if (!name) return;
	const tags = name.querySelector('.tag-wrap');
	if (tags) {
		h1.querySelector(':scope > .tag-wrap')?.remove();
		h1.appendChild(tags);
	}
	if (name.firstChild?.nodeType === Node.TEXT_NODE) {
		const inner = document.createElement('div');
		inner.className = 'name-inner';
		while (name.firstChild) {
			const node = name.firstChild;
			if (node.nodeType === Node.TEXT_NODE) node.data = node.data.replace(/\u00a0/g, ' ');
			inner.appendChild(node);
		}
		name.appendChild(inner);
	}
	return h1;
}

// One isolated layout for all candidate sizes. Width-only changes reuse the table.
function measureTitle(text, font) {
	const probe = document.createElement('div');
	probe.className = 'rnp-title-probe';
	probe.style.font = font;
	for (let size = 24; size <= 60; size++) {
		const span = document.createElement('span');
		span.style.fontSize = size + 'px';
		span.textContent = text;
		probe.appendChild(span);
	}
	document.body.appendChild(probe);
	try {
		return Array.from(probe.children, span => span.offsetWidth);
	} finally {
		probe.remove();
	}
}

function fitTitle(widths, width, height) {
	let lo = 0, hi = widths.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (widths[mid] <= width) lo = mid + 1;
		else hi = mid;
	}
	return Math.max(24, Math.min(lo + 23, Math.max(45, Math.min(60, height * 0.05))));
}

function observeTitle(page, info, cleanup) {
	let title, widths, lastText, lastFont;
	const resize = new ResizeObserver(() => page.schedule('title'));
	const refresh = () => {
		const next = info.querySelector('.title');
		if (title !== next) {
			resize.disconnect();
			title = next;
			if (title) resize.observe(title);
		}
		if (!title || page.exclusiveMode === 'lyric-only') return;
		const width = title.clientWidth;
		if (!width) return;
		const h1 = prepareTitle(title);
		if (!h1) return;
		const text = title.textContent;
		const style = getComputedStyle(h1);
		const font = [style.fontStyle, style.fontWeight, '24px', style.fontFamily].join(' ');
		if (!widths || lastText !== text || lastFont !== font) {
			widths = measureTitle(text, font);
			lastText = text;
			lastFont = font;
		}
		const size = fitTitle(widths, width, document.body.clientHeight) + 'px';
		if (h1.style.fontSize !== size) h1.style.setProperty('font-size', size, 'important');
	};
	const observer = new MutationObserver(() => page.schedule('title'));
	observer.observe(info, { childList: true, subtree: true, characterData: true });
	cleanup.push(() => {
		page.measureTitle = null;
		observer.disconnect();
		resize.disconnect();
	});
	page.measureTitle = refresh;
	listen(cleanup, document, 'rnp-font-family-changed', () => page.schedule('title'));
	listen(cleanup, document.fonts, 'loadingdone', () => {
		widths = null;
		page.schedule('fonts');
	});
	page.schedule('title');
}

const addOrRemoveGlobalClassByOption = (name, enabled) => document.body.classList.toggle(name, !!enabled);

function addSettingsMenu(page, cleanup) {
	const { isFM, root } = page;
	let initializing = true;
	const settingsMenu = document.createElement('div');
	settingsMenu.id = isFM ? 'settings-menu-fm' : 'settings-menu';
	settingsMenu.innerHTML = isFM
		? settingsMenuHTML.replace(/(id|for)="(.*?)"/gi, '$1="$2-fm"')
		: settingsMenuHTML;
	root.querySelector('#' + settingsMenu.id)?.remove();
	root.appendChild(settingsMenu);
	cleanup.push(() => settingsMenu.remove());

	const sliderEnhance = (slider) => {
		const isMidSlider = slider.classList.contains("mid-slider");
		slider.addEventListener("input", e => {
			const value = e.target.value;
			const min = e.target.min;
			const max = e.target.max;
			const percent = (value - min) / (max - min);
			let bg = `linear-gradient(90deg, var(--rnp-accent-color) ${percent * 100}%, #dfe1e422 ${percent * 100}%)`;
			if (!isMidSlider) e.target.style.background = bg;

			if (value !== e.target.getAttribute("default")) {
				e.target.parentElement.classList.add("changed");
			} else {
				e.target.parentElement.classList.remove("changed");
			}
		});
		if (slider.parentElement.querySelector(".rnp-slider-reset")) {
			slider.parentElement.querySelector(".rnp-slider-reset").addEventListener("click", e => {
				const slider = e.target.parentElement.parentElement.querySelector(".rnp-slider");
				slider.value = slider.getAttribute("default");
				slider.dispatchEvent(new Event("input"));
				slider.dispatchEvent(new Event("change"));
			});
		}
		slider.dispatchEvent(new Event("input"));
	}
	const bindCheckboxToClass = (checkbox, className, defaultValue = false, callback = () => {}) => {
		checkbox.checked = getSetting(checkbox.id, defaultValue);
		checkbox.addEventListener("change", e => {
			if (!initializing) setSetting(checkbox.id, e.target.checked);
			addOrRemoveGlobalClassByOption(className, e.target.checked);
			callback(e.target.checked);
		});
		addOrRemoveGlobalClassByOption(className, checkbox.checked);
		callback(checkbox.checked);
	}
	const bindCheckboxToFunction = (checkbox, func, defaultValue = false) => {
		checkbox.checked = getSetting(checkbox.id, defaultValue);
		checkbox.addEventListener("change", e => {
			if (!initializing) setSetting(checkbox.id, e.target.checked);
			func(e.target.checked);
		});
		func(checkbox.checked);
	}
	const bindSliderToCSSVariable = (slider, variable, defaultValue = 0, event = 'input', mapping = (x) => { return x }, addClassWhenAdjusting = '') => {
		const apply = value => {
			if (variable === '--bg-blur-for-none-bg-mask') {
				document.body.classList.toggle('rnp-none-mask-blur', Number(value) > 0);
			}
			setVariable(document.body, variable, mapping(value));
		};
		slider.value = getSetting(slider.id, defaultValue);
		slider.addEventListener(event, e => {
			const value = e.target.value;
			apply(value);
		});
		slider.addEventListener("change", e => {
			setSetting(slider.id, e.target.value);
		});
		if (addClassWhenAdjusting) {
			slider.addEventListener("mousedown", e => {
				document.body.classList.add(addClassWhenAdjusting);
			});
			slider.addEventListener("mouseup", e => {
				document.body.classList.remove(addClassWhenAdjusting);
			});
		}
		apply(slider.value);
		sliderEnhance(slider);
	}
	const bindSliderToFunction = (slider, func, defaultValue = 0, event = 'input', mapping = (x) => { return x }, addClassWhenAdjusting = '') => {
		slider.value = getSetting(slider.id, defaultValue);
		slider.addEventListener(event, e => {
			const value = e.target.value;
			func(mapping(value));
		});
		slider.addEventListener("change", e => {
			setSetting(slider.id, e.target.value);
		});
		if (addClassWhenAdjusting) {
			slider.addEventListener("mousedown", e => {
				document.body.classList.add(addClassWhenAdjusting);
			});
			slider.addEventListener("mouseup", e => {
				document.body.classList.remove(addClassWhenAdjusting);
			});
		}
		func(mapping(slider.value));
		sliderEnhance(slider);
	}
	const bindSelectGroupToClasses = (selectGroup, defaultValue, mapping = (x) => { return x }, callback = (x) => {}) => {
		const buttons = selectGroup.querySelectorAll(".rnp-select-group-btn");
		const select = value => {
			buttons.forEach(button => {
				const option = button.getAttribute('value');
				button.classList.toggle('selected', option === value);
				document.body.classList.toggle(mapping(option), option === value);
			});
			callback(value);
		};
		buttons.forEach(button => {
			button.addEventListener('click', () => {
				const value = button.getAttribute('value');
				setSetting(selectGroup.id, value);
				select(value);
			});
		});
		select(getSetting(selectGroup.id, defaultValue));
	};
	const getOptionDom = (selector) => {
		return settingsMenu.querySelector(isFM ? `${selector}-fm` : selector);
	}

	let displayOffset;
	const initSettings = () => {
		// 外观
		const exclusiveModes = getOptionDom('#exclusive-modes');
		const centerLyric = getOptionDom('#center-lyric');
		const autoHideMiniSongInfo = getOptionDom('#auto-hide-mini-song-info');
		const colorScheme = getOptionDom('#color-scheme');
		const accentColorVariant = getOptionDom('#accent-color-variant');
		const textShadow = getOptionDom('#text-shadow');
		const textGlow = getOptionDom('#text-glow');
		const refinedControlBar = getOptionDom('#refined-control-bar');
		const alwaysShowBottomBar = getOptionDom('#always-show-bottombar');
		const bottomProgressBar = getOptionDom('#bottom-progressbar');
		const enableProgressbarPreview = getOptionDom('#enable-progressbar-preview');
		bindSelectGroupToClasses(exclusiveModes, 'all', (x) => x === 'all' ? 'no-exclusive-mode' : x, () => {
			page.schedule('settings');
		});
		bindCheckboxToClass(centerLyric, 'center-lyric', false);
		bindCheckboxToClass(autoHideMiniSongInfo, 'auto-hide-mini-song-info', true);
		bindSelectGroupToClasses(colorScheme, 'auto', (x) => `rnp-${x}`);
		bindSelectGroupToClasses(accentColorVariant, 'primary', (x) => `accent-color-${x}`, (x) => {
			if (x == 'off') document.body.classList.remove('enable-accent-color');
			else document.body.classList.add('enable-accent-color');
			window.accentColorVariant = (x == 'off') ? 'primary' : x;
			currentThemes.forEach(applyTheme);
		});
		bindCheckboxToClass(textShadow, 'rnp-shadow', false, (x) => {
			if (x) {
				textGlow.checked = false;
				textGlow.dispatchEvent(new Event('change'));
			}
		});
		bindCheckboxToClass(textGlow, 'rnp-text-glow', false, (x) => {
			if (x) {
				textShadow.checked = false;
				textShadow.dispatchEvent(new Event('change'));
			}
		});
		bindCheckboxToClass(refinedControlBar, 'refined-control-bar', true);
		bindCheckboxToClass(alwaysShowBottomBar, 'always-show-bottombar', false);
		bindCheckboxToClass(bottomProgressBar, 'rnp-bottom-progressbar', false);
		bindCheckboxToClass(enableProgressbarPreview, 'enable-progressbar-preview', true);

		// 封面
		const horizontalAlign = getOptionDom('#horizontal-align');
		const verticalAlign = getOptionDom('#vertical-align');
		const rectangleCover = getOptionDom('#rectangle-cover');
		const albumSize = getOptionDom('#album-size');
		const coverBlurryShadow = getOptionDom('#cover-blurry-shadow');
		bindSelectGroupToClasses(horizontalAlign, 'left', (x) => { return `horizontal-align-${x}` }, () => { page.schedule('title');});
		bindSelectGroupToClasses(verticalAlign, 'bottom', (x) => { return `vertical-align-${x}` }, () => { page.schedule('title');});
		bindCheckboxToClass(rectangleCover, 'rectangle-cover', true);
		bindSliderToFunction(albumSize, (x) => {
			window.albumSize = x;
			const img = root.querySelector(isFM ? '.fmplay .cvr.j-curr img' : '.n-single .cdimg img');
			if (!img?.src) return;
			const currentSrc = img.src;
			const newSrc = currentSrc.replace(/thumbnail=\d+y\d+/g, `thumbnail=${window.albumSize}y${window.albumSize}`);
			if (currentSrc !== newSrc) {
				img.src = newSrc;
			}
		}, 200, 'change', (x) => { return x === 200 ? 210 : x });
		bindCheckboxToClass(coverBlurryShadow, 'cover-blurry-shadow', true, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-cover-shadow-type', { detail: { type: x ? 'colorful' : 'black' } }));
		});

		// 背景
		const backgroundType = getOptionDom('#background-type');
		const bgBlur = getOptionDom('#bg-blur');
		const bgDim = getOptionDom('#bg-dim');
		const bgDimForGradientBg = getOptionDom('#bg-dim-for-gradient-bg');
		const bgDimForFluidBg = getOptionDom('#bg-dim-for-fluid-bg');
		const bgBlurForNoneBgMask = getOptionDom('#bg-blur-for-none-bg-mask');
		const bgDimForNoneBgMask = getOptionDom('#bg-dim-for-none-bg-mask');
		const bgOpacity = getOptionDom('#bg-opacity');
		const gradientBgDynamic = getOptionDom('#gradient-bg-dynamic');
		const staticFluid = getOptionDom('#static-fluid');
		bindSelectGroupToClasses(backgroundType, 'blur', (x) => `rnp-bg-${x}`, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-background-type', { detail: { type: x } }));
		});
		bindSliderToCSSVariable(bgBlur, '--bg-blur', 90, 'change', (x) => { return `${x}px` });
		bindSliderToCSSVariable(bgDim, '--bg-dim', 55, 'change', (x) => { return x / 100 });
		bindSliderToCSSVariable(bgDimForGradientBg, '--bg-dim-for-gradient-bg', 45, 'change', (x) => { return x / 100 });
		bindSliderToCSSVariable(bgDimForFluidBg, '--bg-dim-for-fluid-bg', 30, 'change', (x) => { return x / 100 });
		bindSliderToCSSVariable(bgBlurForNoneBgMask, '--bg-blur-for-none-bg-mask', 0, 'change', (x) => { return `${x}px` });
		bindSliderToCSSVariable(bgDimForNoneBgMask, '--bg-dim-for-none-bg-mask', 0, 'change', (x) => { return x / 100 });
		bindSliderToCSSVariable(bgOpacity, '--bg-opacity', 0, 'change', (x) => { return 1 - x / 100 });
		bindCheckboxToClass(gradientBgDynamic, 'gradient-bg-dynamic', true);
		bindCheckboxToClass(staticFluid, 'static-fluid', false, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-static-fluid', { detail: x }));
		});

		// 歌词
		const originalLyricBold = getOptionDom('#original-lyric-bold');
		const lyricFontSize = getOptionDom('#lyric-font-size');
		const lyricRomajiSizeEm = getOptionDom('#lyric-romaji-size-em');
		const lyricTranslationSizeEm = getOptionDom('#lyric-translation-size-em');
		const lyricFade = getOptionDom('#lyric-fade');
		const lyricZoom = getOptionDom('#lyric-zoom');
		const lyricBlur = getOptionDom('#lyric-blur');
		const lyricRotate = getOptionDom('#lyric-rotate');
		const RotateCurvature = getOptionDom('#rotate-curvature');
		const karaokeAnimation = getOptionDom('#karaoke-animation');
		const currentLyricAlignmentPercentage = getOptionDom('#current-lyric-alignment-percentage');
		const lyricStagger = getOptionDom('#lyric-stagger');
		const lyricAnimationTiming = getOptionDom('#lyric-animation-timing');
		const lyricGlow = getOptionDom('#lyric-glow');
		const lyricContributorsDisplay = getOptionDom('#lyric-contributors-display');

		bindCheckboxToClass(originalLyricBold, 'original-lyric-bold', true);

		bindSliderToFunction(lyricFontSize, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-lyric-font-size', { detail: x }));
		}, 32, 'change');
		bindSliderToFunction(lyricRomajiSizeEm, (x) => {
			setVariable(document.body, '--lyric-romaji-size-em', `${x}em`);
			page.schedule('settings');
		}, 0.6, 'change');
		bindSliderToFunction(lyricTranslationSizeEm, (x) => {
			setVariable(document.body, '--lyric-translation-size-em', `${x}em`);
			page.schedule('settings');
		}, 1.0, 'change');

		bindCheckboxToFunction(lyricZoom, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-lyric-zoom', { detail: x }));
		}, false);
		bindCheckboxToFunction(lyricFade, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-lyric-fade', { detail: x }));
		}, false);
		bindCheckboxToFunction(lyricBlur, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-lyric-blur', { detail: x }));
		}, false);
		bindCheckboxToClass(lyricRotate, 'lyric-rotate', false, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-lyric-rotate', { detail: x }));
		});
		bindSliderToFunction(RotateCurvature, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-rotate-curvature', { detail: x }));
		}, 30, 'change');
		bindSelectGroupToClasses(karaokeAnimation, 'float', (x) => `rnp-karaoke-animation-${x}`, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-karaoke-animation', { detail: x }));
		});
		bindSelectGroupToClasses(currentLyricAlignmentPercentage, '50', (x) => `rnp-current-lyric-alignment-${x}`, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-current-lyric-alignment-percentage', { detail: parseInt(x) }));
		});
		bindCheckboxToFunction(lyricStagger, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-lyric-stagger', { detail: x }));
		}, true);
		bindSelectGroupToClasses(lyricAnimationTiming, 'smooth', (x) => `rnp-lyric-animation-timing-${x}`);
		bindCheckboxToFunction(lyricGlow, (x) => {
			document.dispatchEvent(new CustomEvent('rnp-lyric-glow', { detail: x }));
		}, true);
		bindSelectGroupToClasses(lyricContributorsDisplay, 'hover', (x) => `rnp-lyric-contributors-${x}`);

		const lyricOffsetSlider = getOptionDom('#rnp-lyric-offset-slider');
		const lyricOffsetAdd = getOptionDom('#rnp-lyric-offset-add');
		const lyricOffsetSub = getOptionDom('#rnp-lyric-offset-sub');
		const lyricOffsetReset = getOptionDom('#rnp-lyric-offset-reset');
		const lyricOffsetNumber = getOptionDom('#rnp-lyric-offset-number');
		const lyricOffsetTip = getOptionDom('#rnp-lyric-offset-tip');
		displayOffset = ms => {
			lyricOffsetNumber.textContent = `${['-', '', '+'][Math.sign(ms) + 1]}${(Math.abs(ms) / 1000).toFixed(1).replace(/\.0$/, '')}s`;
			if (ms === 0) lyricOffsetTip.textContent = '未设置';
			else lyricOffsetTip.textContent = (ms > 0 ? '歌词提前' : '歌词滞后');
			if (ms === 0) lyricOffsetReset.classList.remove('active');
			else lyricOffsetReset.classList.add('active');
		};
		bindSliderToFunction(lyricOffsetSlider, (ms) => {
			ms = parseInt(ms);
			displayOffset(ms);
			document.dispatchEvent(new CustomEvent('rnp-global-offset', { detail: ms }));
			if (!initializing) setSetting('lyric-offset', ms);
		}, parseInt(getSetting('lyric-offset', 0)), 'change');

		const setLyricOffsetValue = (ms) => {
			lyricOffsetSlider.value = ms;
			lyricOffsetSlider.dispatchEvent(new Event('input'));
			lyricOffsetSlider.dispatchEvent(new Event('change'));
		};
		lyricOffsetAdd.addEventListener('click', () => {
			setLyricOffsetValue(parseInt(getSetting('lyric-offset', 0)) + 100);
		});
		lyricOffsetSub.addEventListener('click', () => {
			setLyricOffsetValue(parseInt(getSetting('lyric-offset', 0)) - 100);
		});
		lyricOffsetReset.addEventListener('click', () => {
			setLyricOffsetValue(0);
		});

		// 字体
		const customFont = getOptionDom('#custom-font');
		bindCheckboxToClass(customFont, 'rnp-custom-font', false, () => page.schedule('fonts'));
		const customFontSectionContainer = getOptionDom('#rnp-custom-font-section');
		cleanup.push(mountFontSettings(customFontSectionContainer, { isFM }));

		// 实验性选项
		const fluidMaxFramerate = getOptionDom('#fluid-max-framerate');
		const fluidBlur = getOptionDom('#fluid-blur');
		const hideEntireBottombar = getOptionDom('#hide-entire-bottombar-when-idle');
		const presentationMode = getOptionDom('#presentation-mode');
		bindSliderToFunction(fluidMaxFramerate, (x) => {
			const index = Number(x);
			fluidRates.forEach((rate, i) => {
				const name = `rnp-fluid-max-framerate-${rate === Infinity ? 'inf' : rate}`;
				document.body.classList.toggle(name, i === index);
			});
			document.dispatchEvent(new CustomEvent('rnp-fluid-rate', { detail: fluidRates[index] }));
		}, 4, 'change');
		bindSliderToCSSVariable(fluidBlur, '--fluid-blur', 6, 'change', (x) => `${parseInt(Math.pow(2, x))}px`);
		bindCheckboxToClass(hideEntireBottombar, 'hide-entire-bottombar-when-idle', false);
		presentationMode.checked = document.body.classList.contains('presentation-mode');
		page.presentationMode = presentationMode;
		presentationMode.addEventListener("change", e => {
			addOrRemoveGlobalClassByOption('presentation-mode', e.target.checked);
			pages.forEach(other => {
				if (other.presentationMode) other.presentationMode.checked = e.target.checked;
			});
		});

		// 杂项
		const hideSongAliasName = getOptionDom('#hide-song-alias-name');
		const hideComments = getOptionDom('#hide-comments');
		const partialBg = getOptionDom('#partial-bg');
		bindCheckboxToClass(hideSongAliasName, 'hide-song-alias-name', false);
		bindCheckboxToClass(hideComments, 'hide-comments', false);
		bindCheckboxToClass(partialBg, 'partial-bg', false);

		// 关于
		const versionNumber = getOptionDom('#rnp-version-number');
		versionNumber.textContent = loadedPlugins.RefinedNowPlaying.manifest.version;
		const openWhatsNew = getOptionDom('#open-whats-new');
		openWhatsNew.addEventListener('click', () => {
			whatsNew(true);
		});
	}
	initSettings();
	initializing = false;
	// Only mirror the other menu's controls. The originating handler already
	// updates body styles and dispatches the configuration event.
	listen(cleanup, document, 'rnp-setting-changed', ({ detail: { name, value } }) => {
		const control = getOptionDom('#' + name);
		if (!control) return;
		if (control.type === 'checkbox') control.checked = value;
		else if (control.type === 'range' && control.value !== String(value)) {
			control.value = value;
			control.dispatchEvent(new Event('input'));
			if (name === 'rnp-lyric-offset-slider') displayOffset(Number(value));
		} else if (control.classList.contains('rnp-select-group')) {
			for (const button of control.querySelectorAll('.rnp-select-group-btn')) {
				button.classList.toggle('selected', button.value === value);
			}
		}
	});
	initTabs(page, settingsMenu, cleanup);
	hijackFailureNoticeCheck();
}

function initTabs(page, menu, cleanup) {
	const tabs = menu.querySelectorAll('.rnp-settings-menu-tab');
	const container = menu.querySelector('.rnp-settings-menu-inner');
	const sections = Array.from(container.querySelectorAll('.rnp-group'));
	const toggle = menu.querySelector('input.rnp-settings');
	let offsets, active, frame;
	const measure = () => offsets ??= sections.map(section => section.offsetTop);
	const update = () => {
		frame = null;
		const top = container.scrollTop;
		const positions = measure();
		let i = sections.length - 1;
		if (top + container.clientHeight < container.scrollHeight) {
			while (i > 0 && positions[i] > top) i--;
		}
		const name = sections[i].dataset.tab;
		if (name === active) return;
		active = name;
		tabs.forEach(tab => tab.classList.toggle('active', tab.dataset.tab === name));
	};
	const schedule = () => {
		if (frame == null && toggle.checked) frame = requestAnimationFrame(update);
	};
	const invalidate = () => {
		offsets = null;
		schedule();
	};
	const resize = new ResizeObserver(invalidate);
	sections.forEach(section => resize.observe(section));
	resize.observe(container);
	cleanup.push(() => {
		resize.disconnect();
		if (frame != null) cancelAnimationFrame(frame);
	});
	tabs.forEach(tab => listen(cleanup, tab, 'click', () => {
		const index = sections.findIndex(section => section.dataset.tab === tab.dataset.tab);
		container.scrollTo({ top: measure()[index] + 5, behavior: 'smooth' });
	}));
	listen(cleanup, container, 'scroll', schedule);
	listen(cleanup, toggle, 'change', () => {
		if (toggle.checked) {
			document.dispatchEvent(new CustomEvent('rnp-settings-open', { detail: { isFM: page.isFM } }));
			invalidate();
		}
	});
}

// A session owns every resource attached to one host page. The mode index also
// lets us retire the previous page if the host inserts its replacement first.
const sessions = new WeakMap();
const pages = new Map();
let sessionNumber = 0;
const isFMRoute = () => location.hash.startsWith('#/m/fm/');
const exclusiveMode = () => ['lyric-only', 'song-info-only']
	.find(mode => document.body.classList.contains(mode)) ?? 'all';

function listen(cleanup, target, event, handler) {
	if (!target) return;
	target.addEventListener(event, handler);
	cleanup.push(() => target.removeEventListener(event, handler));
}

function releaseAll(cleanup) {
	for (const remove of cleanup.reverse()) {
		try {
			remove();
		} catch (error) {
			console.warn('RNP cleanup failed', error);
		}
	}
	cleanup.length = 0;
}

function renderInto(parent, className, element, cleanup) {
	const node = document.createElement('div');
	node.className = className;
	parent.appendChild(node);
	cleanup.push(() => {
		ReactDOM.unmountComponentAtNode(node);
		node.remove();
	});
	ReactDOM.render(element, node);
	return node;
}

function createSession(root, isFM) {
	const sessionId = ++sessionNumber;
	const cleanup = [];
	const current = () => root.isConnected && sessions.get(root)?.sessionId === sessionId;
	let frame = null, fallback = null, reason, lastSize, hasBox = true;
	const page = {
		root, sessionId, isFM, cleanup, current,
		listen: (target, type, fn) => listen(cleanup, target, type, fn),
		bind: (selector, mount, intact) => {
			cleanup.push(watchElement(selector, node => {
				const local = [];
				mount(node, local);
				return () => releaseAll(local);
			}, { root, intact }));
		},
		isActive: () => current() && page.visible,
		schedule: why => {
			if (!page.isActive()) return;
			// A resize in the same frame must not suppress a settings or visibility change.
			if (why !== 'title' && (!reason || (why !== 'resize' && why !== 'settled'))) reason = why;
			if (frame == null) frame = requestAnimationFrame(flush);
		},
		updateState: () => {
			const playingPage = document.body.classList.contains('mq-playing');
			const visible = current() && hasBox && !document.hidden && !root.hidden &&
				!root.classList.contains('f-dn') && root.getAttribute('aria-hidden') !== 'true' &&
				(isFM ? isFMRoute() && !(playingPage && pages.has(false)) : playingPage);
			const mode = exclusiveMode();
			if (page.visible === visible && page.exclusiveMode === mode) return;
			page.visible = visible;
			page.exclusiveMode = mode;
			announce();
			cancel();
			if (visible) {
				page.schedule('visible');
				// A single fallback for hosts that skip animationend or initially report zero size.
				fallback = setTimeout(() => page.schedule('settled'), 600);
			}
		},
		dispose: () => {
			if (sessions.get(root) !== page) return;
			sessions.delete(root);
			pages.delete(isFM);
			page.visible = false;
			announce();
			cancel();
			if (!isFM) exitPresentation();
			releaseAll(cleanup);
			root.classList.remove('patched');
			currentThemes.delete(isFM);
		}
	};
	function announce() {
		document.dispatchEvent(new CustomEvent('rnp-page-state', {
			detail: { isFM, visible: page.visible, exclusiveMode: page.exclusiveMode }
		}));
	}
	function cancel() {
		if (frame != null) cancelAnimationFrame(frame);
		clearTimeout(fallback);
		frame = null;
		reason = null;
	}
	function flush() {
		frame = null;
		if (!page.isActive()) return;
		page.measureTitle?.();
		if (!reason || !page.lyrics || page.exclusiveMode === 'song-info-only') return;
		const why = reason;
		reason = null;
		const { clientWidth: width, clientHeight: height } = page.lyrics;
		if (!width || !height) return;
		const size = `${width}x${height}`;
		if (lastSize === size && (why === 'resize' || why === 'settled')) return;
		lastSize = size;
		window.dispatchEvent(new CustomEvent('recalc-lyrics', {
			detail: { reason: why, isFM, sessionId }
		}));
	}
	function settled(event) {
		if (event.target !== root) return;
		clearTimeout(fallback);
		page.schedule('settled');
	}
	sessions.set(root, page);
	pages.set(isFM, page);
	root.classList.add('patched');
	const observer = new MutationObserver(page.updateState);
	observer.observe(root, { attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden'] });
	const resize = new ResizeObserver(entries => {
		for (const entry of entries) {
			if (entry.target !== root) continue;
			hasBox = entry.contentRect.width > 0 && entry.contentRect.height > 0;
			page.updateState();
		}
		page.schedule('resize');
	});
	resize.observe(root);
	page.mountLyrics = (parent, local) => {
		page.lyrics = renderInto(parent, 'lyric', <Lyrics isFM={isFM} />, local);
		local.push(() => {
			resize.unobserve(page.lyrics);
			page.lyrics = null;
		});
		resize.observe(page.lyrics);
		// The host can insert the lyrics container after the first page notification.
		if (page.visible !== undefined) announce();
		page.schedule('mount');
	};
	cleanup.push(() => observer.disconnect(), () => resize.disconnect());
	page.listen(root, 'animationend', settled);
	page.listen(root, 'transitionend', settled);
	page.listen(window, 'resize', () => page.schedule('resize'));
	return page;
}

function mountPage(root, isFM) {
	if (sessions.has(root)) return;
	pages.get(isFM)?.dispose();
	const page = createSession(root, isFM);
	const onCover = image => {
		if (page.current()) calcAccentColor(image, isFM);
	};
	const mountBackground = (image, local) => {
		renderInto(root, isFM ? 'rnp-bg fm-bg' : 'rnp-bg',
			<Background type={getSetting('background-type', 'blur')} image={image}
				isFM={isFM} isActive={page.isActive} imageChangedCallback={isFM ? onCover : undefined} />,
			local);
	};

	if (isFM) {
		page.bind(null, page.mountLyrics, parent => parent.contains(page.lyrics));
		page.bind('.fmplay .covers', mountBackground);
	} else {
		mountTrack(page, mountBackground, onCover);
		whatsNew();
	}
	page.bind(null, (_, local) => addSettingsMenu(page, local),
		parent => parent.contains(page.presentationMode));
	page.updateState();
}

function mountTrack(page, mountBackground, onCover) {
	const { root, cleanup } = page;
	let cover, info;
	const mini = [];
	cleanup.push(() => releaseAll(mini));
	const mountMini = () => {
		releaseAll(mini);
		if (!cover || !info) return;
		renderInto(root, 'rnp-mini-song-info', <MiniSongInfo image={cover} infContainer={info} />, mini);
	};
	page.bind('.n-single .cdimg img', (dom, local) => {
		cover = dom;
		const parent = dom.closest('.cdimg');
		local.push(() => { cover = null; mountMini(); });
		local.push(watchCover(dom, (url, image) => onCover(url ? image : null),
			loading => parent.classList.toggle('loading', loading)));
		mountBackground(dom, local);
		renderInto(root, 'rnp-cover-shadow-controller', <CoverShadow image={dom} />, local);
		mountMini();
		listen(local, dom, 'contextmenu', (e) => {
			e.preventDefault();
			e.stopPropagation();
			const imageURL = dom.src.replace(/^orpheus:\/\/cache\/\?/, '').replace(/\?.*$/, '');
			showContextMenu(e.clientX, e.clientY, [
				{
					label: '复制图片地址',
					callback: () => {
						copyTextToClipboard(imageURL);
					}
				},
				{
					label: '在浏览器中打开图片',
					callback: () => {
						betterncm.app.exec(`${imageURL}`);
					}
				}
			]);
		});
	});

	page.bind('.g-singlec-ct .n-single .mn .head .inf', (dom, local) => {
		info = dom;
		local.push(() => { info = null; mountMini(); });
		observeTitle(page, dom, local);
		mountMini();
		const addCopySelectionToItems = (items, closetSelector) => {
			const selection = window.getSelection();
			if (selection.toString().trim() && selection.baseNode.parentElement.closest(closetSelector)) {
				const selectedText = selection.toString().trim();
				items.unshift({
					label: '复制',
					callback: () => {
						copyTextToClipboard(selectedText);
					}
				});
			}
		};
		listen(local, dom, 'contextmenu', (e) => {
			e.preventDefault();
			e.stopPropagation();

			if (e.target.closest('.title .name')) {
				const songName = dom.querySelector('.title .name').innerText;
				const items = [
					{
						label: '复制歌曲名',
						callback: () => {
							copyTextToClipboard(songName);
						}
					}
				];
				addCopySelectionToItems(items, '.title .name');
				showContextMenu(e.clientX, e.clientY, items);
				return;
			}

			if (e.target.closest('.info .alias')) {
				const songAlias = dom.querySelector('.info .alias').innerText;
				const items = [
					{
						label: '复制歌曲别名',
						callback: () => {
							copyTextToClipboard(songAlias);
						}
					}
				];
				addCopySelectionToItems(items, '.info .alias');
				showContextMenu(e.clientX, e.clientY, items);
				return;
			}
		});
	});

	page.bind('.g-singlec-ct .n-single .wrap', page.mountLyrics, parent => parent.contains(page.lyrics));
}

function installFullScreen(cleanup) {
	const button = document.createElement('div');
	const clock = document.createElement('div');
	button.className = 'rnp-full-screen-button';
	button.title = '全屏';
	clock.className = 'rnp-full-screen-clock';
	document.body.append(button, clock);
	let timer;
	const update = () => {
		clearTimeout(timer);
		if (!document.fullscreenElement || document.hidden ||
			!document.body.classList.contains('rnp-full-screen')) return;
		const date = new Date();
		const time = [date.getHours(), date.getMinutes()].map(v => String(v).padStart(2, '0')).join(':');
		if (clock.textContent !== time) clock.textContent = time;
		timer = setTimeout(update, 60000 - date.getTime() % 60000);
	};
	const sync = () => {
		const active = !!document.fullscreenElement;
		if (active && document.fullscreenElement !== document.documentElement) return;
		if (loadedPlugins.RoundCornerNCM) betterncm.app.setRoundedCorner(!active);
		document.body.classList.toggle('rnp-full-screen', active);
		button.title = active ? '退出全屏' : '全屏';
		update();
	};
	listen(cleanup, button, 'click', () => {
		if (document.fullscreenElement) document.exitFullscreen();
		else document.documentElement.requestFullscreen();
	});
	listen(cleanup, document, 'fullscreenchange', sync);
	listen(cleanup, document, 'visibilitychange', update);
	cleanup.push(() => {
		clearTimeout(timer);
		button.remove();
		clock.remove();
	});
}

function installIdleDetection(cleanup) {
	let lastMove = performance.now(), lastWake = -Infinity;
	let timer, leaving = false;
	const tick = () => {
		const remaining = (leaving ? lastWake + 325 : lastMove + 1500) - performance.now();
		if (remaining > 0) {
			timer = setTimeout(tick, remaining);
			return;
		}
		timer = null;
		document.body.classList.add('rnp-idle');
	};
	listen(cleanup, document, 'mousemove', () => {
		leaving = false;
		lastMove = performance.now();
		if (timer == null) {
			document.body.classList.remove('rnp-idle');
			lastWake = lastMove;
			tick();
		}
	});
	listen(cleanup, document, 'mouseout', e => {
		if (e.relatedTarget !== null || leaving) return;
		leaving = true;
		clearTimeout(timer);
		tick();
	});
	tick();
	cleanup.push(() => clearTimeout(timer));
}

function installPlayerControls(cleanup) {
	for (const selector of ['#main-player', '.m-pinfo']) {
		cleanup.push(watchElement(selector, dom => {
			const local = [];
			const leave = () => document.body.classList.remove('bottombar-hover');
			listen(local, dom, 'mouseenter', () => document.body.classList.add('bottombar-hover'));
			listen(local, dom, 'mouseleave', leave);
			return () => {
				releaseAll(local);
				if (dom.matches(':hover')) leave();
			};
		}));
	}
	for (const isFM of [false, true]) {
		const selector = isFM ? '.m-player-fm .prg' : '#main-player .prg';
		cleanup.push(watchElement(selector, dom => {
			const local = [];
			const classes = 'rnp-progressbar-preview' + (isFM ? ' rnp-progressbar-preview-fm' : '');
			renderInto(document.body, classes, <ProgressbarPreview dom={dom} isFM={isFM} />, local);
			return () => releaseAll(local);
		}));
	}
}

function exitPresentation() {
	document.body.classList.remove('presentation-mode');
	pages.forEach(page => {
		if (page.presentationMode) page.presentationMode.checked = false;
	});
}

function installPages(cleanup) {
	const body = document.body;
	const theme = document.createElement('link');
	theme.rel = 'stylesheet';
	document.head.appendChild(theme);
	let playing, cancelFM;
	const sync = () => {
		const now = body.classList.contains('mq-playing');
		if (now !== playing) {
			playing = now;
			if (playing) theme.href = 'orpheus://orpheus/style/res/less/default/css/skin.ls.css';
			else {
				theme.removeAttribute('href');
				exitPresentation();
				if (body.classList.contains('rnp-full-screen') && document.fullscreenElement) {
					document.exitFullscreen();
				}
			}
		}
		pages.forEach(page => page.updateState());
	};

	// The FM page may be nested under a persistent host. Observe only its
	// ancestor chain for removal once discovery has completed.
	const fmParents = new MutationObserver(() => {
		const fm = pages.get(true);
		if (fm && !fm.root.isConnected) {
			fm.dispose();
			findFM();
		}
	});
	const findFM = () => {
		cancelFM?.();
		if (!isFMRoute() || pages.has(true)) return;
		cancelFM = waitForElement('#page_pc_userfm_songplay', root => {
			fmParents.disconnect();
			for (let node = root.parentElement; node && node !== body; node = node.parentElement) {
				fmParents.observe(node, { childList: true });
			}
			mountPage(root, true);
		});
	};
	const observer = new MutationObserver(records => {
		let added, removed = false;
		for (const record of records) {
			if (record.type !== 'childList') continue;
			if (record.removedNodes.length) removed = true;
			for (const node of record.addedNodes) {
				if (node.isConnected && node.classList?.contains('g-single')) added = node;
			}
		}
		if (removed) {
			pages.forEach(page => {
				if (!page.root.isConnected) {
					page.dispose();
					if (page.isFM) {
						fmParents.disconnect();
						findFM();
					}
				}
			});
		}
		if (added) {
			body.classList.add('mq-playing');
			added.classList.add('z-show');
			mountPage(added, false);
		}
		sync();
	});
	observer.observe(body, { attributes: true, attributeFilter: ['class'], childList: true });
	listen(cleanup, document, 'visibilitychange', sync);
	listen(cleanup, window, 'hashchange', () => {
		findFM();
		sync();
	});
	cleanup.push(() => {
		observer.disconnect();
		fmParents.disconnect();
		cancelFM?.();
		pages.forEach(page => page.dispose());
		theme.remove();
	});
	const existing = document.querySelector('.g-single:not(.patched)');
	if (existing) mountPage(existing, false);
	findFM();
	sync();
}

// intercept src setter of HTMLImageElement
const _src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', {
	get: function() {
		return _src.get.call(this);
	},
	set: function(src) {
		if (this.classList.contains('j-flag') && typeof src === 'string') {
			if (!window.albumSize) {
				window.albumSize = 210;
			}
			src = src.replace(/thumbnail=\d+y\d+/g, `thumbnail=${window.albumSize}y${window.albumSize}`);
			if (src.startsWith('data:image/gif;')) {
				src = 'orpheus://cache/?https://p1.music.126.net/UeTuwE7pvjBpypWLudqukA==/3132508627578625.jpg';
			}
		}
		return _src.set.call(this, src);
	}
});

let unload;
plugin.onLoad(() => {
	unload?.();
	const cleanup = [];
	unload = () => {
		releaseAll(cleanup);
	};
	listen(cleanup, window, 'pagehide', event => {
		if (!event.persisted) unload();
	});
	compatibilityWizard();

	document.body.classList.add('refined-now-playing');

	if (!loadedPlugins['MaterialYouTheme']) {
		document.body.classList.add('no-material-you-theme');
	}

	// Listen system theme change
	const toggleSystemDarkmodeClass = (media) => {
		document.body.classList.add(media.matches ? 'rnp-system-dark' : 'rnp-system-light');
		document.body.classList.remove(media.matches ? 'rnp-system-light' : 'rnp-system-dark');
		if (document.body.classList.contains('rnp-system-dynamic-theme-auto')) {
			window.mdThemeType = media.matches ? 'dark' : 'light';
		}
	};
	const systemDarkmodeMedia = window.matchMedia('(prefers-color-scheme: dark)');
	listen(cleanup, systemDarkmodeMedia, 'change', () => toggleSystemDarkmodeClass(systemDarkmodeMedia));
	toggleSystemDarkmodeClass(systemDarkmodeMedia);
	installFullScreen(cleanup);
	installIdleDetection(cleanup);
	installPlayerControls(cleanup);
	installPages(cleanup);
});

plugin.onConfig((tools) => {
	return dom("div", {},
		dom("span", { innerHTML: "打开正在播放界面以调整设置 " , style: { fontSize: "18px" } }),
		tools.makeBtn("打开", async () => {
			document.querySelector("a[data-action='max']").click();
		}),
		dom("div", { innerHTML: "" , style: { height: "20px" } }),
		dom("span", { innerHTML: "进入兼容性检查页面 " , style: { fontSize: "18px" } }),
		tools.makeBtn("兼容性检查", async () => {
			compatibilityWizard(true);
		})
	);
});
