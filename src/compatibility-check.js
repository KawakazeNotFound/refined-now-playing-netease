import './compatibility-check.scss';
import { compareVersions } from 'compare-versions';

const useState = React.useState;
const useEffect = React.useEffect;
const useRef = React.useRef;

function mountOnce(id, Component) {
	if (document.getElementById(id)) return;
	const root = document.createElement('div');
	root.id = id;
	document.body.appendChild(root);
	let closed = false;
	const close = () => {
		if (closed) return;
		closed = true;
		ReactDOM.unmountComponentAtNode(root);
		root.remove();
	};
	ReactDOM.render(<Component close={close} />, root);
}

function Wizard({ close }) {
	const [result, setResult] = useState(null);
	const mounted = useRef(false);
	React.useLayoutEffect(() => {
		mounted.current = true;
		return () => { mounted.current = false; };
	}, []);
	useEffect(() => {
		let cancelled = false;
		const run = async () => {
			const checks = {};
			try {
				checks.isNCMOutdated = compareVersions(betterncm.ncm.getNCMVersion(), '2.10.6') < 0;
			} catch {
				checks.incomplete = true;
			}
			checks.isBetterNCMOutdated = typeof betterncm_native === 'undefined' ||
				!betterncm.app.writeConfig || !betterncm.app.readConfig || !betterncm_native.app?.reloadIgnoreCache;
			if (!betterncm.app.readConfig) checks.incomplete = true;
			if (betterncm.app.readConfig) {
				const [gpu, hijack] = await Promise.allSettled([
					betterncm.app.readConfig('cc.microblock.betterncm.remove-disable-gpu'),
					betterncm.app.readConfig('cc.microblock.betterncm.cpp_side_inject_feature_disabled')
				]);
				if (cancelled) return;
				checks.incomplete ||= gpu.status === 'rejected' || hijack.status === 'rejected';
				if (hijack.status === 'fulfilled') checks.isHijackDisabled = hijack.value === 'true';
				if (gpu.status === 'fulfilled' && gpu.value === 'true') checks.isGPUDisabled = false;
				if (gpu.status === 'fulfilled' && gpu.value !== 'true') {
					checks.isGPUDisabled = await new Promise(resolve => {
						channel.call('app.getLocalConfig', enabled => resolve(!Number(enabled)), ['setting', 'hardware-acceleration']);
					});
				}
			}
			return checks;
		};
		const finish = checks => {
			if (cancelled || !mounted.current) return;
			cancelled = true;
			clearTimeout(timer);
			if (!Object.values(checks).some(Boolean)) {
				localStorage.setItem('refined-now-playing-wizard-done', 'true');
			}
			setResult(checks);
		};
		const timer = setTimeout(() => finish({ incomplete: true }), 8000);
		run().then(finish, () => finish({ incomplete: true }));
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, []);

	if (!result) return (
		<div className="rnp-compatibility-check" aria-busy="true">
			<p role="status">正在检查兼容性…</p>
			<button onClick={close}>跳过</button>
		</div>
	);
	const { isNCMOutdated, isBetterNCMOutdated, isGPUDisabled, isHijackDisabled, incomplete } = result;
	const needsAttention = Object.values(result).some(Boolean);

	return (
		<div className="rnp-compatibility-check">
			<div className="rnp-compatibility-check__title">
				<h2>兼容性检查</h2>
				<h3>Refined Now Playing</h3>
			</div>
			<div className="rnp-compatibility-check__content">
				<p>欢迎使用 Refined Now Playing。</p>
				<p>在开始之前，请依照本提示检查和更正兼容性问题，否则可能会遇到渲染错误、性能降低、功能失效等问题。</p>
				{isNCMOutdated && 
					<>
						<h1>网易云版本</h1>
						<p>Refined Now Playing 需要 2.10.6 及以上版本的网易云才能正常工作。</p>
						<p className="warning">检测到您的网易云版本过旧，将会导致 Refined Now Playing 无法正常工作。请更新网易云。</p>
						<Button text="下载新版网易云" disabledAfterDone={false} onClick={async() => {
							await betterncm.app.exec("https://music.163.com/#/download");
						}}/>
					</>
				}
				<h1>BetterNCM 版本</h1>
				<p>请尽可能将 BetterNCM 更新到最新版本，BetterNCM 版本过低会导致 Refined Now Playing 插件无法运行。</p>
				<p>目前推荐使用最新稳定版。如果版本过旧，请在 BetterNCM Installer 中，点击 “重装/更新” 以更新最新版。</p>
				{isBetterNCMOutdated && <p className="warning">检测到您的 BetterNCM 版本过旧，可能会导致 Refined Now Playing 无法正常工作。请更新 BetterNCM。</p>}
				{!isBetterNCMOutdated && <p className="pass">检测到您的 BetterNCM 版本没有过旧。但如果仍然出现问题，请尝试更新 BetterNCM。</p>}
				<Button text="下载 BetterNCM Installer" disabledAfterDone={false} onClick={async() => {
					await betterncm.app.exec("https://github.com/MicroCBer/BetterNCM-Installer/releases");
				}}/>
				<h1>GPU 加速</h1>
				<p>如果 GPU 加速被禁用，可能会导致：卡顿、模糊背景渲染错误、帧数低、CPU 占用高等问题。</p>
				{
					incomplete && isGPUDisabled == null ? <p>未能读取 GPU 状态。</p> : isGPUDisabled ? (
						<p className="warning">检测到您的 GPU 加速已被禁用，可能会导致 Refined Now Playing 无法正常工作。请启用 GPU 加速。</p>
					) : (
						<p className="pass">未检测到您的 GPU 加速被禁用。但如果仍旧出现以上问题，请尝试使用以下的按钮启用 GPU 加速。</p>
					)
				}
				<Button text="启用 GPU 加速" disabled={isGPUDisabled == null || isBetterNCMOutdated} disabledAfterDone={true} onClick={async () => {
					await betterncm.app.writeConfig("cc.microblock.betterncm.remove-disable-gpu", "true");
					await betterncm_native.app.restart();
				}} clickedText="已启用 GPU 加速" />
				<h1>Hijack JS 注入</h1>
				<p>如果 Hijack JS 注入被禁用，会导致无法正常显示歌词。</p>
				{
					incomplete && isHijackDisabled == null ? <p>未能读取注入状态。</p> : isHijackDisabled ? (
						<p className="warning">检测到您的 Hijack JS 注入已被禁用。请启用 Hijack JS 注入。</p>
					) : (
						<p className="pass">Hijack JS 注入未被禁用。但如果仍旧无法显示歌词，请点击以下 "清空 Hijack 缓存按钮"。</p>
					)
				}
				{
					<Button text="启用 Hijack JS 注入" disabledAfterDone={true} disabled={!isHijackDisabled || isBetterNCMOutdated} onClick={async () => {
						await betterncm.app.writeConfig("cc.microblock.betterncm.cpp_side_inject_feature_disabled", "false");
						if (mounted.current) setResult(prev => ({ ...prev, isHijackDisabled: false }));
						betterncm_native.app.reloadIgnoreCache();
					}} clickedText="已启用 Hijack JS 注入" />
				}
				{
					isHijackDisabled === false && (
						<Button text="清空 Hijack 缓存" disabled={isBetterNCMOutdated} disabledAfterDone={true} onClick={async () => {
							betterncm_native.app.reloadIgnoreCache();
						}}/>
					)
				}
				<h1>性能</h1>
				{
					<>
						<p>Refined Now Playing 的某些效果依赖 GPU 渲染，如果设备 GPU 性能较差，会造成低帧率、高占用等问题。</p>
						<p>如果已完成上述步骤，<b>但仍然出现性能问题，请尝试在播放页面右上角菜单中，检查以下选项：</b></p>
						<ul>
							<li><b>打开 "静态流体" 开关，这将大幅减少 GPU 占用</b></li>
						</ul>
						<p>如果您仍然觉得占用过高，请避免开启以下选项（一般对性能影响不大）：</p>
						<ul>
							<li>流体背景</li>
							<li>歌词模糊</li>
							<li>文字阴影</li>
						</ul>
					</>
				}
				<h1>完成</h1>
				{incomplete && <p className="warning">部分检查未完成，请稍后从插件设置重新打开检查。</p>}
				{
					needsAttention ? (
						<>
							<p className="warning">请先完成上述检查步骤，然后点击完成。</p>
							<p>您也可以选择跳过。如果出现问题需要修复，可以在插件设置中调出此页面。</p>
						</>
					) : (
						<>
							<p className="pass">🎉 您的 Refined Now Playing 已经可以正常工作了。</p>
							<p>点击下方按钮关闭本引导。如果需要，您可以随时可以在插件设置中调出此页面。</p>
							<p><b>如果不显示歌词，请重启一次网易云。（退出并再次打开）</b></p>
						</>
					)
				}
				<button
					className="finish"
					onClick={() => {
						localStorage.setItem("refined-now-playing-wizard-done", "true");
						betterncm_native.app.reloadIgnoreCache();
					}}
					disabled={needsAttention}
				>
					完成并不再提示
				</button>
				{
					needsAttention &&
					<>
						<Button text="跳过" disabledAfterDone={true} onClick={() => {
							close();
						}}/>
						<Button text="跳过并不再提示" disabledAfterDone={true} onClick={() => {
							localStorage.setItem("refined-now-playing-wizard-done", "true");
							close();
						}}/>
					</>
				}
			</div>
		</div>
	)
}

function Button(props) {
	const [clicked, setClicked] = useState(false);
	const [disabled, setDisabled] = useState(false);
	const busy = useRef(false);
	const mounted = useRef(false);
	React.useLayoutEffect(() => {
		mounted.current = true;
		return () => { mounted.current = false; };
	}, []);
	const run = async () => {
		if (busy.current || props.disabled) return;
		busy.current = true;
		setDisabled(true);
		try {
			await props.onClick();
			if (mounted.current) setClicked(true);
			if (props.disabledAfterDone ?? true) return;
		} catch (error) {
			console.error('[RNP] Compatibility action failed', error);
		}
		busy.current = false;
		if (mounted.current) setDisabled(false);
	};
	return (
		<button className="action-button" disabled={disabled || props.disabled} onClick={run}>
			{clicked ? (props.clickedText ?? props.text) : props.text}
		</button>
	);
}

export function compatibilityWizard(force = false) {
	const id = 'refined-now-playing-wizard';
	if (document.getElementById(id)) return;
	if (force) localStorage.removeItem('refined-now-playing-wizard-done');
	if (!localStorage.getItem('refined-now-playing-wizard-done')) mountOnce(id, Wizard);
}

function HijackFailureNotice({ close }) {
	return (
		<div className="hijack-failure-notice">
			<div className='info'>
				<div>Hijack 错误</div>
				<div>Refined Now Playing 无法正常工作，可能导致歌词无法显示。<strong>请重启网易云以修复此问题。</strong></div>
			</div>
			<div className="action">
				<button onClick={close}>×</button>
			</div>
		</div>
	);
}

let noticeCheck;
export function hijackFailureNoticeCheck() {
	const id = 'refined-now-playing-hijack-failure-notice';
	if (document.getElementById(id)) return Promise.resolve();
	if (!noticeCheck) {
		noticeCheck = Promise.resolve().then(() => betterncm.app.getSucceededHijacks())
			.then(items => {
				if (!items.some(item => item.includes('RefinedNowPlaying'))) mountOnce(id, HijackFailureNotice);
			})
			.catch(error => console.warn('[RNP] Unable to check injection status', error))
			.finally(() => { noticeCheck = null; });
	}
	return noticeCheck;
}
