import './mini-song-info.scss';
import { watchCover } from './utils.js';

const { useState, useEffect } = React;

export function MiniSongInfo({ image, infContainer }) {
	const [{ title, artist }, setInfo] = useState({ title: '', artist: '' });
	const [album, setAlbum] = useState('');
	useEffect(() => watchCover(image, src => setAlbum(src)), [image]);

	useEffect(() => {
		let raf = null, previousTitle, previousArtist;
		const update = () => {
			raf = null;
			const title = infContainer.querySelector('.title .name')?.textContent.trim() ?? '';
			const artists = infContainer.querySelectorAll('.info .playfrom > li:first-child a');
			const artist = Array.from(artists, node => node.textContent.trim()).join(' / ');
			if (title === previousTitle && artist === previousArtist) return;
			previousTitle = title;
			previousArtist = artist;
			setInfo({ title, artist });
		};
		const schedule = () => {
			if (raf === null) raf = requestAnimationFrame(update);
		};
		const content = new MutationObserver(schedule);
		const bind = () => {
			content.disconnect();
			for (const node of infContainer.querySelectorAll('.title, .info')) {
				content.observe(node, { childList: true, subtree: true, characterData: true });
			}
			schedule();
		};
		const structure = new MutationObserver(bind);
		structure.observe(infContainer, { childList: true });
		bind();
		return () => {
			cancelAnimationFrame(raf);
			content.disconnect();
			structure.disconnect();
		};
	}, [infContainer]);

	return (
		<>
			<div className="album">
				{album && <img src={album} alt="" />}
			</div>
			<div className="info">
				<div className="title">{title}</div>
				<div className="artist">{artist}</div>
			</div>
		</>
	);
}
