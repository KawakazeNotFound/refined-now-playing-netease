import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { getSetting, setSetting } from './utils';
import './font-settings.scss';

let fontsPromise;
function queryFonts() {
	if (!fontsPromise) {
		fontsPromise = Promise.resolve().then(() => legacyNativeCmder.call('os.querySystemFonts'))
			.then(result => {
				if (!Array.isArray(result?.[1])) throw new TypeError('Invalid font list');
				return result[1].filter(name => typeof name === 'string');
			})
			.catch(() => {
				fontsPromise = null;
				return null;
			});
	}
	return fontsPromise;
}

function savedFonts() {
	try {
		const fonts = JSON.parse(getSetting('font-family', '[]'));
		return Array.isArray(fonts) ? fonts : [];
	} catch {
		return [];
	}
}

function applyFonts(fontFamily) {
	let style = document.querySelector('#rnp-font-family-controller');
	if (!style) {
		style = document.createElement('style');
		style.id = 'rnp-font-family-controller';
		document.head.appendChild(style);
	}
	const names = fontFamily.map(font => "'" + String(font).replace(/[\\']/g, "\\$&") + "'").join(', ');
	const css = `
		body.rnp-custom-font .g-single-track .lyric *,
		body.rnp-custom-font .n-single .head *,
		body.rnp-custom-font .m-fm > *:not(.fmcmt) * {
			font-family: ${names || 'inherit'} !important;
		}
	`;
	if (style.textContent !== css) {
		style.textContent = css;
		window.dispatchEvent(new Event('recalc-lyrics'));
	}
}

export function mountFontSettings(container, props) {
	const root = createRoot(container);
	root.render(<FontSettings {...props} />);
	return () => root.unmount();
}

export function FontSettings(props) {
	const [fontFamily, setFamily] = React.useState(savedFonts);
	const [opens, setOpens] = React.useState(0);
	const container = React.useRef(null);
	const focus = React.useRef(false);
	React.useLayoutEffect(() => {
		applyFonts(fontFamily);
	}, [fontFamily]);

	React.useLayoutEffect(() => {
		const section = container.current;
		const isFM = props.isFM ?? !!section.closest('#settings-menu-fm');
		const show = ({ detail }) => {
			if (typeof detail?.isFM === 'boolean' && detail.isFM !== isFM) return;
			setOpens(count => count + 1);
		};
		const sync = event => setFamily(event.detail);
		document.addEventListener('rnp-settings-open', show);
		document.addEventListener('rnp-font-family-changed', sync);
		if (section.closest('.rnp-settings-menu')?.previousElementSibling?.checked) setOpens(count => count + 1);
		return () => {
			document.removeEventListener('rnp-settings-open', show);
			document.removeEventListener('rnp-font-family-changed', sync);
		};
	}, [props.isFM]);

	const update = fonts => {
		if (JSON.stringify(fontFamily) === JSON.stringify(fonts)) return;
		setSetting('font-family', JSON.stringify(fonts));
		document.dispatchEvent(new CustomEvent('rnp-font-family-changed', { detail: fonts }));
	};
	return (
		<div ref={container}>
			{opens > 0 ? <FontPicker opens={opens} fontFamily={fontFamily} setFontFamily={update} autoFocus={focus.current} /> :
				<input className="rnp-font-placeholder" placeholder="选择字体" onFocus={() => {
					focus.current = true;
					setOpens(count => count + 1);
				}} />}
		</div>
	);
}

// Defer module evaluation without introducing extra chunks in the plugin bundle.
let controls;
function FontPicker({ opens, fontFamily, setFontFamily, autoFocus }) {
	if (!controls) {
		const { ThemeProvider, createTheme } = require('@mui/material/styles');
		controls = {
			TextField: require('@mui/material/TextField').default,
			Autocomplete: require('@mui/material/Autocomplete').default,
			ThemeProvider,
			darkTheme: createTheme({ palette: { mode: 'dark' } })
		};
	}
	const { TextField, Autocomplete, ThemeProvider, darkTheme } = controls;
	const [fontList, setFontList] = React.useState([]);
	const [failed, setFailed] = React.useState(false);
	const installed = React.useMemo(() => new Set(fontList), [fontList]);
	React.useEffect(() => {
		let active = true;
		queryFonts().then(list => {
			if (!active) return;
			setFailed(list === null);
			if (list) setFontList(list);
		});
		return () => { active = false; };
	}, [opens]);
	return (
		<>
			<ThemeProvider theme={darkTheme}>
				<Autocomplete
					multiple
					value={fontFamily}
					onChange={(event, newValue) => {
						setFontFamily(newValue);
					}}
					options={fontList}
					openOnFocus
					getOptionLabel={(option) => option}
					componentsProps={{ popper: { className: 'rnp-font-list' } }}
					fullWidth
					freeSolo
					forcePopupIcon={false}
					renderInput={(params) => (
						<TextField
							{...params}
							autoFocus={autoFocus}
							variant="outlined"
							label="选择字体"
							placeholder=""
						/>
					)}
				/>
			</ThemeProvider>
			{failed && <span className="rnp-checkbox-note">字体列表读取失败，重新打开设置可重试。</span>}
			<span className="rnp-checkbox-note">某些字体可能不在列表中，需要手动输入</span>
			<span className="rnp-checkbox-note">如果顺序在前的字体缺少某些字符，则会使用顺序在后的字体，依次顺延</span>
			<label className="rnp-checkbox-label">字体预设</label>
			<FontPreset fonts={['MiSans Medium', 'MiSans']} name="MISans" url="https://cdn.cnbj1.fds.api.mi-img.com/vipmlmodel/font/MiSans/MiSans.zip" setFontFamily={setFontFamily} installed={installed}/>
			<FontPreset fonts={['Source Han Sans SC VF', 'Source Han Sans CN', 'Noto Sans', '思源黑体', 'Source Han Sans VF', 'Source Han Sans']} name="思源黑体" url="https://github.com/adobe-fonts/source-han-sans/raw/release/Variable/OTF/SourceHanSansSC-VF.otf" setFontFamily={setFontFamily} installed={installed}/>
			<FontPreset fonts={['Source Han Serif SC VF', 'Source Han Serif CN', 'Noto Serif', '思源宋体', 'Source Han Serif VF', 'Source Han Serif']} name="思源宋体" url="https://github.com/adobe-fonts/source-han-serif/raw/release/Variable/OTF/SourceHanSerifSC-VF.otf" setFontFamily={setFontFamily} installed={installed}/>
			<FontPreset fonts={['PingFang SC', '苹方 常规'] } name="苹方" url="https://github.com/ShmilyHTT/PingFang/archive/refs/heads/master.zip" setFontFamily={setFontFamily} installed={installed}/>
			<FontPreset fonts={['Microsoft YaHei UI', 'Microsoft YaHei']} name="微软雅黑" url="" setFontFamily={setFontFamily} installed={installed}/>
			<FontPreset fonts={['Microsoft JhengHei UI', 'Microsoft JhengHei']} name="微软正黑" url="" setFontFamily={setFontFamily} installed={installed}/>
		</>
	  );
}
function FontPreset(props) {
	const hasFont = props.fonts.some(font => props.installed.has(font));

	return (
		<div className="rnp-font-preset">
			<label className="rnp-font-preset-label">{props.name}</label>
			{
				hasFont && (
					<button className="rnp-font-preset-button" onClick={() => props.setFontFamily(props.fonts)}>应用</button>
				)
			}
			{
				!hasFont && (
					<button className="rnp-download-font-button" onClick={async() => {
						await betterncm.app.exec(props.url);
					}}>
						<svg xmlns="http://www.w3.org/2000/svg" height="20" viewBox="0 96 960 960" width="20"><path d="M259.717 895q-40.442 0-69.08-28.787Q162 837.425 162 797v-74h98v74h440v-74h98v74q0 40.425-28.799 69.213Q740.401 895 699.96 895H259.717ZM481 727 249 495l70-68 113 113V203h98v337l113-113 70 68-232 232Z"/></svg>
					</button>
				)
			}
		</div>
	)
}
