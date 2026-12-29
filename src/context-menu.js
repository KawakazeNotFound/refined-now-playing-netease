import './context-menu.scss';

const { useLayoutEffect, useCallback, useRef } = React;
let activeMenu = null;

function ContextMenu({ x, y, items, dispose }) {
	const menuRef = useRef(null);
	const closing = useRef(false);
	const closeMenu = useCallback(() => {
		if (closing.current || !menuRef.current) return;
		closing.current = true;
		const fade = menuRef.current.animate([{ opacity: 1 }, { opacity: 0 }], {
			duration: 150, easing: 'ease-out', fill: 'forwards'
		});
		fade.onfinish = fade.oncancel = dispose;
	}, [dispose]);

	useLayoutEffect(() => {
		const menu = menuRef.current;
		const { width, height } = menu.getBoundingClientRect();
		const { innerWidth, innerHeight } = window;
		const right = x + width > innerWidth;
		const bottom = y + height > innerHeight;
		menu.style[right ? 'right' : 'left'] = (right ? innerWidth - x : x) + 'px';
		menu.style[bottom ? 'bottom' : 'top'] = (bottom ? innerHeight - y : y) + 'px';
		const start = [bottom, !right, !bottom, right].map(side => side ? '100%' : '0');
		const opening = menu.animate([
			{ clipPath: 'inset(' + start.join(' ') + ' round 10px)', opacity: 0.3 },
			{ clipPath: 'inset(0 0 0 0 round 10px)', opacity: 1 }
		], { duration: 150, easing: 'cubic-bezier(0.4, 0, 0, 1)' });
		menu.focus();
		menu.addEventListener('blur', closeMenu);
		return () => {
			menu.removeEventListener('blur', closeMenu);
			opening.cancel();
		};
	}, [x, y, closeMenu]);

	return (
		<div className="rnp-context-menu" tabIndex={0} ref={menuRef}>
			{items.map((item, index) => item.divider ?
				<div className="rnp-context-menu-devider" key={index} /> :
				<div className="rnp-context-menu-item" key={index} onClick={() => {
					if (closing.current) return;
					item.callback?.();
					closeMenu();
				}}>
					{item.html ? <div dangerouslySetInnerHTML={{ __html: item.html }} /> : item.label}
				</div>
			)}
		</div>
	);
}

export function showContextMenu(x = 0, y = 0, items) {
	activeMenu?.();
	const div = document.createElement('div');
	document.body.appendChild(div);
	let disposed = false;
	const dispose = () => {
		if (disposed) return;
		disposed = true;
		if (activeMenu === dispose) activeMenu = null;
		ReactDOM.unmountComponentAtNode(div);
		div.remove();
	};
	activeMenu = dispose;
	ReactDOM.render(<ContextMenu items={items} x={x} y={y} dispose={dispose} />, div);
}
