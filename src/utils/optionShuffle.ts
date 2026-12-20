const POSITIONAL_OPTION_RE =
  /以上|上述|其余|均正确|均不正确|都不正确|全对|全错|([A-D]\s*[、和与及或]\s*[A-D])|选项\s*[A-D]/;

const TRUE_FALSE_RE = /^(正确|错误|对|错|T|F|True|False)(\s*[（(][✓✗√×][）)])?$/i;

const SESSION_SALT_KEY = 'sat-study-shuffle-salt-v1';

export function getSessionShuffleSalt(): number {
  try {
    const existing = window.sessionStorage.getItem(SESSION_SALT_KEY);
    if (existing && /^\d+$/.test(existing)) return Number(existing);
    const fresh = Math.floor(Math.random() * 899999) + 100000;
    window.sessionStorage.setItem(SESSION_SALT_KEY, String(fresh));
    return fresh;
  } catch {
    return 135791;
  }
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ShuffledOptionEntry<T> {
  item: T;
  originalKey: string;
  displayKey: string;
}

export interface ShuffledOptionResult<T> {
  entries: ShuffledOptionEntry<T>[];
  isShuffled: boolean;
  origToDisplay: Record<string, string>;
  displayToOrig: Record<string, string>;
}

export function canShuffleOptionTexts(texts: string[]): boolean {
  if (texts.length < 2) return false;
  if (texts.length === 2 && texts.every((t) => TRUE_FALSE_RE.test(t.trim()))) return false;
  if (texts.some((t) => POSITIONAL_OPTION_RE.test(t))) return false;
  return true;
}

const DISPLAY_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function buildShuffledOptions<T>(
  items: T[],
  getKey: (item: T) => string,
  getText: (item: T) => string,
  seedKey: string,
  roundNumber: number,
  retryNonce: number,
  sessionSalt: number,
  enabled = true,
): ShuffledOptionResult<T> {
  const texts = items.map(getText);
  const canShuffle = enabled && canShuffleOptionTexts(texts);

  let ordered = [...items];
  let isShuffled = false;

  if (canShuffle) {
    const seed = hashSeed(`${seedKey}|r=${roundNumber}|n=${retryNonce}|s=${sessionSalt}`);
    const rng = mulberry32(seed);
    for (let i = ordered.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = ordered[i];
      ordered[i] = ordered[j];
      ordered[j] = tmp;
    }

    const sameAsOriginal = ordered.every((it, idx) => getKey(it) === getKey(items[idx]));
    if (sameAsOriginal && ordered.length >= 2) {
      const shift = 1 + (seed % (ordered.length - 1));
      ordered = [...ordered.slice(shift), ...ordered.slice(0, shift)];
    }

    isShuffled = !ordered.every((it, idx) => getKey(it) === getKey(items[idx]));
  }

  const origToDisplay: Record<string, string> = {};
  const displayToOrig: Record<string, string> = {};
  const entries: ShuffledOptionEntry<T>[] = ordered.map((item, idx) => {
    const originalKey = getKey(item);
    const displayKey = DISPLAY_LETTERS[idx] ?? originalKey;
    origToDisplay[originalKey] = displayKey;
    displayToOrig[displayKey] = originalKey;
    return { item, originalKey, displayKey };
  });

  return { entries, isShuffled, origToDisplay, displayToOrig };
}

const PROTECTED_SPAN_RE = /```[\s\S]*?```|`[^`\n]+`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$/gm;

const SENTINEL_L = '\uE000';
const SENTINEL_R = '\uE001';

function wrapMapped(ch: string): string {
  return `${SENTINEL_L}${ch}${SENTINEL_R}`;
}

function mapLetterList(raw: string, origToDisplay: Record<string, string>, sortMulti = true): string {
  const tokens = raw.match(/[A-H]/g);
  if (!tokens || tokens.length === 0) return raw;
  if (!tokens.every((ch) => Boolean(origToDisplay[ch]))) return raw;

  const mapped = tokens.map((ch) => origToDisplay[ch]);
  if (tokens.length === 1) {
    return raw.replace(/[A-H]/, wrapMapped(mapped[0]));
  }
  const ordered = sortMulti ? [...mapped].sort() : mapped;
  if (/^[A-H]+$/.test(raw.trim())) {
    return raw.replace(/[A-H]+/, ordered.map(wrapMapped).join(''));
  }
  let idx = 0;
  return raw.replace(/[A-H]/g, () => wrapMapped(ordered[idx++] ?? ''));
}

const NON_OPTION_PREFIX_RE =
  /(?:原卷(?:选项|标答|答案)?|原文|矩阵|变量|集合|系统|推力器|卫星|控制器|定理|引理|命题|条件|步骤|式)\s*(?:为|是|[:：])?\s*$/;

const NON_OPTION_SUFFIX_RE = /^\s*(?:DP|TC|ES|SR|SM|LM|EO|EO|EM|ST|SI|ET|CT|SC|OC)/;

function remapProseSegment(text: string, origToDisplay: Record<string, string>): string {
  let out = text;

  out = out.replace(
    /((?:^|\n)\s*(?:\*\*)?(?:标准答案|参考答案|正确答案|答案)(?:（[^）\n]*）)?)(?:(\s*[:：]\s*)([A-H]{2,8}|[A-H](?:\s*[、,，]\s*[A-H])*))?(\*\*)?(?:(\s*[:：]\s*(?:选\s*)?(?:\*\*)?)([A-H]{2,8}|[A-H](?:\s*[、,，]\s*[A-H])*))?/g,
    (
      full,
      head: string,
      colon1: string | undefined,
      keys1: string | undefined,
      boldEnd: string | undefined,
      colon2: string | undefined,
      keys2: string | undefined,
    ) => {
      if (!keys1 && !keys2) return full;
      const m1 = keys1 ? mapLetterList(keys1, origToDisplay, true) : '';
      const m2 = keys2 ? mapLetterList(keys2, origToDisplay, true) : '';
      return `${head}${colon1 ?? ''}${m1}${boldEnd ?? ''}${colon2 ?? ''}${m2}`;
    },
  );

  out = out.replace(
    /(选项|正确选项|正确项|正确答案为|答案[为是：:]|排除|故选|应选|因此选|所以选|必选|本题选|多选)(\s*)(\*\*)?([A-H](?:\s*[、/和与及]\s*[A-H])*)(\*\*)?/g,
    (
      full,
      kw: string,
      sp: string,
      b1: string | undefined,
      letters: string,
      b2: string | undefined,
      offset: number,
      whole: string,
    ) => {
      const before = whole.slice(Math.max(0, offset - 14), offset);
      const after = whole.slice(offset + full.length, offset + full.length + 10);
      if (/原卷|原文/.test(before)) return full;
      if (NON_OPTION_SUFFIX_RE.test(after)) return full;
      if (/^[A-Za-z0-9_]/.test(after)) return full;
      const mapped = mapLetterList(letters, origToDisplay, true);
      if (mapped === letters) return full;
      return `${kw}${sp}${b1 ?? ''}${mapped}${b2 ?? ''}`;
    },
  );

  out = out.replace(
    /(?<![A-Za-z0-9_])(\*\*)?([A-H](?:\s*[、/和与及]\s*[A-H])*)(\*\*)?(\s*)(?=(?:项|选项|正确|错误|错(?![误]?位)|违背|满足|不满足|符合|不符合|成立|不成立|均正确|均满足))/g,
    (
      full,
      b1: string | undefined,
      letters: string,
      b2: string | undefined,
      sp: string,
      offset: number,
      whole: string,
    ) => {
      const before = whole.slice(Math.max(0, offset - 18), offset);
      const after = whole.slice(offset + full.length, offset + full.length + 12);
      if (NON_OPTION_PREFIX_RE.test(before)) return full;
      if (NON_OPTION_SUFFIX_RE.test(after)) return full;
      const mapped = mapLetterList(letters, origToDisplay, false);
      if (mapped === letters) return full;
      return `${b1 ?? ''}${mapped}${b2 ?? ''}${sp}`;
    },
  );

  return out.replace(/[\uE000\uE001]/g, '');
}

export function remapShuffledAnswerMarkdown(
  markdown: string,
  origToDisplay: Record<string, string>,
): string {
  if (!markdown) return markdown;
  const hasChange = Object.entries(origToDisplay).some(([k, v]) => k !== v);
  if (!hasChange) return markdown;

  const chunks: string[] = [];
  let lastIdx = 0;
  for (const match of markdown.matchAll(PROTECTED_SPAN_RE)) {
    const start = match.index ?? 0;
    if (start > lastIdx) {
      chunks.push(remapProseSegment(markdown.slice(lastIdx, start), origToDisplay));
    }
    chunks.push(match[0]);
    lastIdx = start + match[0].length;
  }
  if (lastIdx < markdown.length) {
    chunks.push(remapProseSegment(markdown.slice(lastIdx), origToDisplay));
  }
  return chunks.join('');
}
