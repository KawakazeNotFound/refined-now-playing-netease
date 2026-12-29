import { getSetting, setVariable, watchCover } from './utils.js';

export function CoverShadow({ image }) {
	React.useEffect(() => {
		const wrap = image.closest('.cdwrap');
		if (!wrap) return;
		let colorful = getSetting('cover-blurry-shadow', true);
		let url;
		const apply = () => {
			wrap.classList.toggle('rnp-colorful-shadow', !!url && colorful);
		};
		const onTypeChange = e => {
			colorful = (e.detail.type ?? 'colorful') === 'colorful';
			apply();
		};
		const unsubscribe = watchCover(image, src => {
			url = src;
			if (!src) wrap.style.removeProperty('--rnp-shadow-image');
			else setVariable(wrap, '--rnp-shadow-image', `url(${JSON.stringify(src)})`);
			apply();
		});
		document.addEventListener('rnp-cover-shadow-type', onTypeChange);
		return () => {
			unsubscribe();
			document.removeEventListener('rnp-cover-shadow-type', onTypeChange);
			wrap.classList.remove('rnp-colorful-shadow');
			wrap.style.removeProperty('--rnp-shadow-image');
		};
	}, [image]);
	return null;
}
