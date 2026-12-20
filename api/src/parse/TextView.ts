// Views of a question the mention finder searches: content characters with their positions, Latin tokens,
// and the sentence boundaries (question marks and full stops) that split it into segments.
// Last edited: 2026-11-27: first version; same day: capital letters and title marks of the raw text are kept
// (a one-word English name such as Wall or Family is trusted only when written as a name), and the text around a
// mention is read across spaces (不要 Benjamin). 2026-12-03: the view can tell whether two tokens belong to one
// written name (nothing but name punctuation between them) and reads a one-character title inside title marks.

const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯]/;
const LATIN_OR_DIGIT = /[a-z0-9]/;
const QUESTION_MARK = /[?？。]/;
const CLAUSE_BREAK = /[,，。;；:：!！?？、]/;
const OPENING_MARK = /[《〈「『“‘"'(（\[]/;
const CLOSING_MARK = /[》〉」』”’"')）\]]/;
const ARTICLES = new Set(["the", "a", "an"]);
/** What cannot stand between two words of one English name: a title mark or quote (another name starts or ends there). */
const NAME_EDGE = /[《》〈〉「」『』]/;

export function isCjk(ch: string): boolean {
  return CJK.test(ch);
}

/** NFKC, lower case, Latin diacritics removed (Lászlo -> laszlo); returns code points. */
export function foldChars(text: string): string[] {
  return foldWithCase(text).chars;
}

/** Folded code points plus, for each, whether the raw character was a capital letter. */
function foldWithCase(text: string): { chars: string[]; upper: boolean[] } {
  const chars: string[] = [];
  const upper: boolean[] = [];
  for (const raw of text.normalize("NFKC")) {
    const lower = raw.toLowerCase();
    const folded = isCjk(lower) ? [lower] : [...lower.normalize("NFD").replace(/[̀-ͯ]/g, "")];
    for (const ch of folded) { chars.push(ch); upper.push(raw !== lower); }
  }
  return { chars, upper };
}

/** Content characters only (hanzi, kana, Hangul, Latin letters, digits), as one squeezed string. */
export function squeeze(text: string): string {
  return foldChars(text).filter((ch) => isCjk(ch) || LATIN_OR_DIGIT.test(ch)).join("");
}

/** Latin tokens of a string: runs of letters and digits; hyphens and apostrophes split tokens. */
export function latinTokens(text: string): string[] {
  return foldChars(text).join("").split(/[^a-z0-9]+/).filter(Boolean);
}

export interface Token {
  text: string;
  start: number;   // index into chars
  end: number;     // exclusive
}

export class TextView {
  /** Folded code points of the whole question. */
  readonly chars: string[];
  /** For each folded code point: the raw character was a capital letter. */
  private readonly upper: boolean[];
  /** Content characters and, for each, its index in chars. */
  readonly content: string[] = [];
  readonly contentPos: number[] = [];
  readonly tokens: Token[] = [];
  /** Indices in chars of every question mark and full stop (people also end questions with 。). */
  readonly boundaries: number[] = [];

  constructor(readonly raw: string) {
    const folded = foldWithCase(raw);
    this.chars = folded.chars;
    this.upper = folded.upper;
    let tokenStart = -1;
    this.chars.forEach((ch, i) => {
      const latin = LATIN_OR_DIGIT.test(ch);
      if (isCjk(ch) || latin) { this.content.push(ch); this.contentPos.push(i); }
      if (QUESTION_MARK.test(ch)) this.boundaries.push(i);
      if (latin && tokenStart < 0) tokenStart = i;
      if (!latin && tokenStart >= 0) { this.pushToken(tokenStart, i); tokenStart = -1; }
    });
    if (tokenStart >= 0) this.pushToken(tokenStart, this.chars.length);
  }

  private pushToken(start: number, end: number): void {
    this.tokens.push({ text: this.chars.slice(start, end).join(""), start, end });
  }

  /** 0 for text up to the first question mark, 1 for text after it, and so on. */
  segmentOf(index: number): number {
    return this.boundaries.filter((b) => b < index).length;
  }

  /** True when no hanzi and no title mark lies between two positions, so the tokens on either side read as one name. */
  joinedAsName(from: number, to: number): boolean {
    return !this.chars.slice(from, to).some((ch) => isCjk(ch) || NAME_EDGE.test(ch));
  }

  /** The Latin token that ends right before `start` as part of the same written name, if any. */
  tokenBefore(start: number): Token | null {
    const token = [...this.tokens].reverse().find((t) => t.end <= start) ?? null;
    return token && /^\s+$/.test(this.chars.slice(token.end, start).join("")) ? token : null;
  }

  /** The single hanzi enclosed by title marks at `index` (《鴉》), or null. */
  markedSingle(index: number): string | null {
    const [open, ch, close] = [this.chars[index - 1] ?? "", this.chars[index], this.chars[index + 1] ?? ""];
    return isCjk(ch) && /[《〈]/.test(open) && /[》〉]/.test(close) ? ch : null;
  }

  /** Number of segments that contain content. */
  segmentCount(): number {
    const last = this.contentPos.length ? this.segmentOf(this.contentPos[this.contentPos.length - 1]) : 0;
    return last + 1;
  }

  /** Folded text of segments 0..upTo (inclusive), without whitespace. */
  textUpTo(upTo: number): string {
    return this.chars.filter((ch, i) => this.segmentOf(i) <= upTo && !/\s/.test(ch)).join("");
  }

  /** Folded text of segments 0..upTo (inclusive) with spaces and marks kept, so word boundaries stay visible. */
  spacedUpTo(upTo: number): string {
    return this.chars.filter((_, i) => this.segmentOf(i) <= upTo).join("");
  }

  /** True when the character at `index` was written as a capital letter. */
  capitalised(index: number): boolean {
    return this.upper[index] === true;
  }

  /** True when the span is written the way acronyms are: two or more capitals (FSA, MoMA), or a capital with digits (V-10). */
  acronymShaped(start: number, end: number): boolean {
    let capitals = 0;
    let digits = 0;
    for (let i = start; i < end; i++) { if (this.upper[i]) capitals++; if (/[0-9]/.test(this.chars[i])) digits++; }
    return this.upper[start] === true && (capitals >= 2 || digits > 0);
  }

  /** True when the span sits right after an opening title mark or quote, or right before a closing one. */
  marked(start: number, end: number): boolean {
    return OPENING_MARK.test(this.chars[start - 1] ?? "") || CLOSING_MARK.test(this.chars[end] ?? "");
  }

  /** True when no hanzi touches the span on that side (a space, a mark, a Latin letter or the edge of the text). */
  openBefore(start: number): boolean {
    return start === 0 || !isCjk(this.chars[start - 1]);
  }

  openAfter(end: number): boolean {
    return end >= this.chars.length || !isCjk(this.chars[end]);
  }

  /** Up to `limit` content characters just before `index`, read across spaces and English articles, up to a clause break. */
  before(index: number, limit: number): string {
    const out: string[] = [];
    let word = "";
    const flush = () => { if (word && !ARTICLES.has(word)) out.unshift(...word); word = ""; };
    for (let i = index - 1; i >= 0 && out.length < limit; i--) {
      const ch = this.chars[i];
      if (CLAUSE_BREAK.test(ch)) break;
      if (LATIN_OR_DIGIT.test(ch)) { word = ch + word; continue; }
      flush();
      if (isCjk(ch)) out.unshift(ch);
    }
    flush();
    return out.slice(-limit).join("");
  }

  /** Up to `limit` content characters just after `index`, read across spaces, up to a clause break. */
  after(index: number, limit: number): string {
    const out: string[] = [];
    for (let i = index; i < this.chars.length && out.length < limit; i++) {
      const ch = this.chars[i];
      if (CLAUSE_BREAK.test(ch)) break;
      if (isCjk(ch) || LATIN_OR_DIGIT.test(ch)) out.push(ch);
    }
    return out.join("");
  }
}
