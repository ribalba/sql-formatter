// eslint-disable-next-line max-classes-per-file
import { rejectIdentCharsPattern, reservedWord } from './regexFactory.js';
import { RegExpLike } from './TokenizerEngine.js';
import { IdentChars } from './TokenizerOptions.js';

// The only non-ASCII characters that are equal to an ASCII letter when ignoring the case.
// Regexes with "iu" flags also treat them as word characters.
const LONG_S = 0x017f; // equal to S
const KELVIN_SIGN = 0x212a; // equal to K

/**
 * Reads the sequence of ASCII word characters at the given position.
 *
 * Remembers the last word, so that several matchers
 * which are tried at the same position only need to read it once.
 */
export class WordReader {
  private regex = /\w+/y;
  private input = '';
  private index = -1;
  private word = '';
  private upperCaseWord = '';

  /** Returns empty string when there is no word */
  public read(input: string, index: number): string {
    if (index !== this.index || input !== this.input) {
      this.regex.lastIndex = index;
      const matches = this.regex.exec(input);
      this.input = input;
      this.index = index;
      this.word = matches ? matches[0] : '';
      this.upperCaseWord = this.word.toUpperCase();
    }
    return this.word;
  }

  /** The last read word in upper case */
  public getUpperCase(): string {
    return this.upperCaseWord;
  }
}

/**
 * An object mimicking the regular expression created by reservedWord(),
 * for matching long lists of words.
 *
 * As the regex has a word boundary at the end, a keyword that consists of only
 * word characters can only match the whole sequence of word characters in the input.
 * So we can look it up from a Set instead of comparing it with each keyword.
 */
export class ReservedWordMatcher implements RegExpLike {
  public lastIndex: number = 0;

  private simpleWords = new Set<string>();
  // Matches all the other keywords, like "DOUBLE PRECISION" or "NET.HOST"
  private otherWordsRegex: RegExp | undefined;
  // Matches when a keyword can end at the current position
  private wordEndRegex: RegExp | undefined;
  private fullRegex: RegExp | undefined;

  constructor(
    private reservedKeywords: string[],
    private identChars: IdentChars = {},
    private wordReader: WordReader = new WordReader()
  ) {
    const otherWords: string[] = [];
    for (const keyword of reservedKeywords) {
      if (/^\w+$/.test(keyword)) {
        this.simpleWords.add(keyword.toUpperCase());
      } else {
        otherWords.push(keyword);
      }
    }
    if (otherWords.length > 0) {
      this.otherWordsRegex = reservedWord(otherWords, identChars);
    }
    const wordEndPattern = rejectIdentCharsPattern(identChars);
    if (wordEndPattern) {
      this.wordEndRegex = new RegExp(wordEndPattern, 'iuy');
    }
  }

  public exec(input: string): string[] | null {
    const word = this.wordReader.read(input, this.lastIndex);
    const wordEnd = this.lastIndex + word.length;

    const nextCharCode = input.charCodeAt(wordEnd);
    if (nextCharCode === LONG_S || nextCharCode === KELVIN_SIGN) {
      return this.execWith(this.getFullRegex(), input);
    }

    // Must be tried first, as the longest keyword should win.
    // When both match, the simple keyword is just the first word of the other one.
    if (this.otherWordsRegex) {
      const matches = this.execWith(this.otherWordsRegex, input);
      if (matches) {
        return matches;
      }
    }

    if (this.simpleWords.has(this.wordReader.getUpperCase()) && this.canEndAt(input, wordEnd)) {
      return [word];
    }
    return null;
  }

  private canEndAt(input: string, index: number): boolean {
    if (!this.wordEndRegex) {
      return true;
    }
    this.wordEndRegex.lastIndex = index;
    return this.wordEndRegex.test(input);
  }

  private execWith(regex: RegExp, input: string): string[] | null {
    regex.lastIndex = this.lastIndex;
    return regex.exec(input);
  }

  // Rarely needed, so we only build it on demand
  private getFullRegex(): RegExp {
    this.fullRegex ??= reservedWord([...this.reservedKeywords], this.identChars);
    return this.fullRegex;
  }
}
