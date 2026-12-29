export interface DynamicLyricWord {
	time: number;
	duration: number;
	flag: number;
	word: string;
	isCJK?: boolean;
	endsWithSpace?: boolean;
	trailing?: boolean;
}

export interface LyricLine {
	time: number;
	duration: number;
	originalLyric: string;
	translatedLyric?: string;
	romanLyric?: string;
	rawLyric?: string;
	dynamicLyricTime?: number;
	dynamicLyric?: DynamicLyricWord[];
}

export interface LyricPureLine {
	time: number;
	lyric: string;
	originalLyric?: string;
	translatedLyric?: string;
	romanLyric?: string;
	rawLyric?: string;
	unsynced?: boolean;
}


export const PURE_MUSIC_LYRIC_LINE = [
	{
		time: 0,
		duration: 5940000,
		originalLyric: "纯音乐，请欣赏",
	},
];

export const PURE_MUSIC_LYRIC_DATA = {
	sgc: false,
	sfy: false,
	qfy: false,
	needDesc: true,
	lrc: {
		version: 1,
		lyric: "[99:00.00]纯音乐，请欣赏\n",
	},
	code: 200,
	briefDesc: null,
};


type Timed = { time: number };

// First row after the playback clock, including all duplicate timestamps.
export function upperBoundTime(rows: Timed[], time: number): number {
	let lo = 0, hi = rows.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (rows[mid].time <= time) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

function lowerBoundTime(rows: Timed[], time: number): number {
	let lo = 0, hi = rows.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (rows[mid].time < time) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

// The old linear scan chose the first row on ties, even for duplicate times.
function nearestIndex(rows: Timed[], time: number): number {
	const next = lowerBoundTime(rows, time);
	if (next > 0 && (next === rows.length || time - rows[next - 1].time <= rows[next].time - time)) {
		return lowerBoundTime(rows, rows[next - 1].time);
	}
	return next;
}

function createDistanceCalculator() {
	const cache = new Map<string, Map<string, number>>();
	let size = 0;
	let prev = new Uint32Array(0), curr = new Uint32Array(0);
	return (a = "", b = "") => {
		if (a === b) return 0;
		if (a.length < b.length) [a, b] = [b, a];
		const hit = cache.get(a)?.get(b);
		if (hit !== undefined) return hit;

		// Trim equal ends, retaining the original UTF-16 edit distance.
		let start = 0, m = a.length, n = b.length;
		while (start < n && a.charCodeAt(start) === b.charCodeAt(start)) start++;
		while (n > start && a.charCodeAt(m - 1) === b.charCodeAt(n - 1)) {
			m--;
			n--;
		}
		m -= start;
		n -= start;
		if (!n) return m;
		if (prev.length <= n) {
			prev = new Uint32Array(n + 1);
			curr = new Uint32Array(n + 1);
		}
		for (let j = 0; j <= n; j++) prev[j] = j;
		for (let i = 1; i <= m; i++) {
			curr[0] = i;
			const code = a.charCodeAt(start + i - 1);
			for (let j = 1; j <= n; j++) {
				curr[j] = code === b.charCodeAt(start + j - 1)
					? prev[j - 1] : 1 + Math.min(prev[j - 1], curr[j - 1], prev[j]);
			}
			const tmp = prev;
			prev = curr;
			curr = tmp;
		}
		if (size < 8192) {
			let row = cache.get(a);
			if (!row) cache.set(a, row = new Map());
			row.set(b, prev[n]);
			size++;
		}
		return prev[n];
	};
}

const isEnglishSentense = (str: string) => {
	if (str.replace(/[\p{P}\p{S}]/gu, '').match(/^[\s\w\u00C0-\u024F]+$/u)) {
		return true;
	}
	return false;
}
const replaceChineseSymbolsToEnglish = (str: string) => {
	return str.replace(/[‘’′]/g, '\'')
			 .replace(/[“”″]/g, '"')
			 .replace(/（/g, '(')
			 .replace(/）/g, ')')
			 .replace(/，/g, ',')
			 .replace(/！/g, '!')
			 .replace(/？/g, '?')
			 .replace(/：/g, ':')
			 .replace(/；/g, ';');
}

export function parseLyric(
	original: string,
	translated: string = "",
	roman: string = "",
	dynamic: string = "",
): LyricLine[] {
	if (dynamic.trim().length === 0) {
		const result: LyricLine[] = parsePureLyric(original).map((v) => ({
			time: v.time,
			originalLyric: v.lyric,
			duration: 0,
			...(v.unsynced ? { unsynced: true } : {}),
		}));

		const firstByTime = new Map<number, LyricLine>();
		for (const row of result) {
			if (!firstByTime.has(row.time)) firstByTime.set(row.time, row);
		}
		for (const line of parsePureLyric(translated)) {
			const target = firstByTime.get(line.time);
			if (target) target.translatedLyric = line.lyric;
		}
		for (const line of parsePureLyric(roman)) {
			const target = firstByTime.get(line.time);
			if (target) target.romanLyric = line.lyric;
		}

		const processed = processLyric(result);
		for (let i = 0; i + 1 < processed.length; i++) {
			processed[i].duration = processed[i + 1].time - processed[i].time;
		}
		return processed;
	} else {
		const timed = parsePureDynamicLyric(dynamic);
		if (!timed.length) return parseLyric(original, translated, roman);

		const originalLyrics = parsePureLyric(original);
		const originalTimes = new Set(originalLyrics.map(line => line.time));
		const distance = createDistanceCalculator();
		const attach = (rows: LyricPureLine[], field: "translatedLyric" | "romanLyric" | "rawLyric") => {
			if (!rows.length) return;
			const times = new Set(rows.map(row => row.time));
			let matches = 0;
			times.forEach(time => { if (originalTimes.has(time)) matches++; });
			const closest = matches / times.size < 0.1;
			for (const line of originalLyrics) {
				// Equal mode used findLast with a strict, open +/-20ms window.
				const index = closest ? nearestIndex(rows, line.time) : lowerBoundTime(rows, line.time + 20) - 1;
				const target = rows[index];
				if (!target || (!closest && Math.abs(target.time - line.time) >= 20)) continue;
				target.originalLyric = (target.originalLyric ? target.originalLyric + " " : "") + line.lyric;
			}
			for (const line of rows) {
				const center = nearestIndex(timed, line.time);
				let best = center, minWeight = Infinity;
				// Original reversed candidate order: +5, -5, ... +1, -1, 0.
				for (let step = 10; step >= 0; step--) {
					const delta = step % 2 === 0 ? step / 2 : -(step + 1) / 2;
					const index = center + delta;
					const candidate = timed[index];
					if (!candidate) continue;
					const weight = distance(line.originalLyric, candidate.originalLyric) * 1000 + (candidate[field] ? 1 : 0);
					if (weight < minWeight) {
						minWeight = weight;
						best = index;
					}
				}
				const target = timed[best];
				target[field] = (target[field] ? target[field] + " " : "") + line.lyric;
			}
		};

		attach(parsePureLyric(translated), "translatedLyric");
		attach(parsePureLyric(roman), "romanLyric");
		attach(originalLyrics.map(line => ({ ...line })), "rawLyric");

		const processed: LyricLine[] = [];
		for (let i = 0; i < timed.length; i++) {
			const line = timed[i], next = timed[i + 1];
			processed.push(line);
			if (!next || !line.originalLyric.trim() || !next.originalLyric.trim() || !line.duration) continue;
			const end = (line.dynamicLyricTime || line.time) + line.duration;
			const gap = Math.min(next.time, next.dynamicLyricTime || next.time) - end;
			if (gap >= 5000) processed.push({ time: end, originalLyric: "", duration: gap });
		}

		//同步原文空格到逐字
		for (let i = 0; i < processed.length; i++) {
			const thisLine = processed[i];
			let raw = thisLine.rawLyric?.trim() ?? "";
			const dynamic = thisLine.dynamicLyric || [];

			for (let j = 0; j < dynamic.length; j++) {
				const thisWord = dynamic[j].word.trimEnd();
				if (raw.startsWith(thisWord)) {
					raw = raw.substring(thisWord.length);
				} else {
					break;
				}
				const match = raw.match(/^\s+/);
				if (match) {
					raw = raw.substring(match[0].length);
					if (!dynamic[j].word.match(/\s$/)) {
						dynamic[j].word += " ";
					}
				}
			}
		}

		// 标记 CJK 字符和是否空格结尾
		const CJKRegex = /([\p{Unified_Ideograph}|\u3040-\u309F|\u30A0-\u30FF])/gu;
		for (let i = 0; i < processed.length; i++) {
			const thisLine = processed[i];
			const dynamic = thisLine.dynamicLyric || [];
			for (let j = 0; j < dynamic.length; j++) {
				if (dynamic[j]?.word?.match(CJKRegex)) {
					dynamic[j].isCJK = true;
				}
				if (dynamic[j]?.word?.match(/\s$/)) {
					dynamic[j].endsWithSpace = true;
				}
			}
		}

		// 标记尾部拖长音
		// 尾部或每个空格之前的第一个非特殊符号字符，长度超过 1 秒
		for (let i = 0; i < processed.length; i++) {
			const thisLine = processed[i];
			const dynamic = thisLine.dynamicLyric || [];
			
			const searchIndexes: number[] = [-1];
			for (let j = 0; j < dynamic.length - 1; j++) {
				if (dynamic[j]?.endsWithSpace || dynamic[j]?.word?.match(/[\,\.\，\。\!\?\？\、\；\：\…\—\~\～\·\‘\’\“\”\ﾞ]/)) {
					if (!dynamic[j]?.word?.match(/[a-zA-Z]+(\'\‘\’)*[a-zA-Z]*/)) {
						searchIndexes.push(j);
					}
				}
			}
			searchIndexes.push(dynamic.length - 1);

			for (let j = searchIndexes.length - 1; j >= 1; j--) {
				let targetIndex: number | null = null;
				for (let k = searchIndexes[j]; k > searchIndexes[j - 1]; k--) {
					const word = dynamic[k].word.trim();
					// special chars and punctuations
					if (word.match(/[\p{P}\p{S}]/gu)) {
						continue;
					}
					// space
					if (word.match(/^\s*$/)) {
						continue;
					}
					targetIndex = k;
					break;
				}
				if (targetIndex === null) {
					continue;
				}
				const target = dynamic[targetIndex];
				if (target.duration >= 1000) {
					target.trailing = true;
				}
			}
		}

		return processLyric(processed);
	}
}

const yrcLineRegexp = /^\[(?<time>[0-9]+),(?<duration>[0-9]+)\](?<line>.*)/;
const yrcWordTimeRegexp =
	/^\((?<time>[0-9]+),(?<duration>[0-9]+),(?<flag>[0-9]+)\)(?<word>[^\(]*)/;
const timeRegexp = /^\[((?<min>[0-9]+):)?(?<sec>[0-9]+([\.:]([0-9]+))?)\]/;
const metaTimeRegexp = /^\[((?<min>[0-9]+):)?(?<sec>[0-9]+([\.:]([0-9]+))?)\-(?<discriminator>[0-9]+)\]/; //[00:00.00-1] 作词 : xxx
export function parsePureLyric(lyric: string): LyricPureLine[] {
	const result: LyricPureLine[] = [];

	for (const line of lyric.split("\n")) {
		let lyric = line.trim();
		const timestamps: number[] = [];
		while (true) {
			const matches = lyric.match(timeRegexp);
			if (matches) {
				const min = Number(matches.groups?.min || "0");
				const sec = Number(matches.groups?.sec.replace(/:/, ".") || "0");
				timestamps.push(Math.floor((min * 60 + sec) * 1000));
				lyric =
					lyric.slice(0, matches.index) +
					lyric.slice((matches.index || 0) + matches[0].length);
				lyric = lyric.trim();
			} else {
				break;
			}
		}
		lyric = lyric.trim();
		for (const time of timestamps) {
			result.push({
				time,
				lyric,
			});
		}
	}

	if (result.length === 0 && lyric.trim().length > 0) {
		return parseUnsyncedLyrics(lyric);
	}

	return result.sort((a, b) => a.time - b.time);;
}

export function parseUnsyncedLyrics(lyric: string): LyricPureLine[] {
	const result: LyricPureLine[] = [];
	for (const line of lyric.split("\n")) {
		let lyric = line.trim();
		if (!lyric.length) {
			continue;
		}
		if (lyric.match(metaTimeRegexp)) {
			continue;
		}
		result.push({
			time: 999999999,
			lyric,
			unsynced: true,
		});
	}
	//console.log(JSON.parse(JSON.stringify(result)));
	// insert to the head
	if (result.length) {
		result.unshift({
			time: 0,
			lyric: '歌词不支持滚动',
			unsynced: true,
		});
	}
	return result;
}

export function parsePureDynamicLyric(lyric: string): LyricLine[] {
	const result: LyricLine[] = [];
	// 解析逐词歌词
	for (const line of lyric.trim().split("\n")) {
		let tmp = line.trim();
		const lineMatches = tmp.match(yrcLineRegexp);
		if (lineMatches) {
			const time = parseInt(lineMatches.groups?.time || "0");
			const duration = parseInt(lineMatches.groups?.duration || "0");
			tmp = lineMatches.groups?.line || "";
			const words: DynamicLyricWord[] = [];
			while (tmp.length > 0) {
				const wordMatches = tmp.match(yrcWordTimeRegexp);
				if (wordMatches) {
					const wordTime = parseInt(wordMatches.groups?.time || "0");
					const wordDuration = parseInt(wordMatches.groups?.duration || "0");
					const flag = parseInt(wordMatches.groups?.flag || "0");
					const word = wordMatches.groups?.word.trimStart();
					const splitedWords = word
						?.split(/\s+/)
						.filter((v) => v.trim().length > 0); // 有些歌词一个单词还是一个句子的就离谱
					if (splitedWords) {
						const splitedDuration = wordDuration / splitedWords.length;
						splitedWords.forEach((subWord, i) => {
							if (i === splitedWords.length - 1) {
								if (/\s/.test((word ?? '')[(word ?? '').length - 1])) {
									words.push({
										time: wordTime + i * splitedDuration,
										duration: splitedDuration,
										flag,
										word: `${subWord.trimStart()} `,
									});
								} else {
									words.push({
										time: wordTime + i * splitedDuration,
										duration: splitedDuration,
										flag,
										word: subWord.trimStart(),
									});
								}
							} else if (i === 0) {
								if (/\s/.test((word ?? '')[0])) {
									words.push({
										time: wordTime + i * splitedDuration,
										duration: splitedDuration,
										flag,
										word: ` ${subWord.trimStart()}`,
									});
								} else {
									words.push({
										time: wordTime + i * splitedDuration,
										duration: splitedDuration,
										flag,
										word: subWord.trimStart(),
									});
								}
							} else {
								words.push({
									time: wordTime + i * splitedDuration,
									duration: splitedDuration,
									flag,
									word: `${subWord.trimStart()} `,
								});
							}
						});
					}
					tmp = tmp.slice(wordMatches.index || 0 + wordMatches[0].length);
				} else {
					break;
				}
			}
			const line: LyricLine = {
				time,
				duration,
				originalLyric: words.map((v) => v.word).join(""),
				dynamicLyric: words,
				dynamicLyricTime: time,
			};
			result.push(line);
		}
	}
	return result.sort((a, b) => a.time - b.time);
}

// 处理歌词，去除一些太短的空格间曲段，并为前摇太长的歌曲加前导空格
export function processLyric(lyric: LyricLine[]): LyricLine[] {
	if (
		lyric.length > 0 &&
		lyric[lyric.length - 1].time === 5940000 &&
		lyric[lyric.length - 1].duration === 0
	) {
		// 纯音乐，请欣赏
		return PURE_MUSIC_LYRIC_LINE;
	}

	const result: LyricLine[] = [];

	let isSpace = false;
	lyric.forEach((thisLyric, i, lyric) => {
		if (thisLyric.originalLyric.trim().length === 0) {
			const nextLyric = lyric[i + 1];
			if (nextLyric && nextLyric.time - thisLyric.time > 5000 && !isSpace) {
				result.push(thisLyric);
				isSpace = true;
			}
		} else {
			isSpace = false;
			result.push(thisLyric);
		}
	});

	while (result[0]?.originalLyric.length === 0) {
		result.shift();
	}

	if (result[0]?.time > 5000) {
		result.unshift({
			time: 500,
			duration: result[0]?.time - 500,
			originalLyric: "",
		});
	}

	// 在英文句子中转化中文引号到英文分割号，中文标点到英文标点
	for (let i = 0; i < result.length; i++) {
		const thisLine = result[i];
		if (!isEnglishSentense(thisLine?.originalLyric)) {
			continue;
		}
		if (thisLine?.dynamicLyric) {
			for (let j = 0; j < thisLine.dynamicLyric.length; j++) {
				thisLine.dynamicLyric[j].word = replaceChineseSymbolsToEnglish(thisLine.dynamicLyric[j].word);
			}
		}
		if (thisLine?.originalLyric) {
			thisLine.originalLyric = replaceChineseSymbolsToEnglish(thisLine.originalLyric);
		}
	}

	return result;
}
/*
plugin.onLoad((injectPlugin) => {
	const plugin = injectPlugin.mainPlugin;
	plugin.parseLyric = parseLyric;
	plugin.getLyricData = getLyricData;
	plugin.parsePureLyric = parsePureLyric;
	plugin.parsePureDynamicLyric = parsePureDynamicLyric;
});
*/