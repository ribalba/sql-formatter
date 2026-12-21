import {
  IdentChars,
  PlainQuoteType,
  PrefixedQuoteType,
  QuoteType,
  VariableType,
} from './TokenizerOptions.js';

// These functions find the ASCII characters that a token can start with.
// They correspond to the functions in regexFactory.ts with similar names.
//
// The result may contain characters that no token really starts with,
// but it must never miss one. When in doubt they return undefined,
// which means that the token can start with any character.

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';

const isAscii = (char: string) => char.charCodeAt(0) < 128;

const bothCases = (char: string) => char.toUpperCase() + char.toLowerCase();

const quoteFirstChars: Record<PlainQuoteType, string> = {
  '``': '`',
  '[]': '[',
  '""-qq': '"',
  '""-bs': '"',
  '""-qq-bs': '"',
  '""-raw': '"',
  "''-qq": "'",
  "''-bs": "'",
  "''-qq-bs": "'",
  "''-raw": "'",
  '$$': '$',
  "'''..'''": "'",
  '""".."""': '"',
  '{}': '{',
  "q''": 'Qq',
};

/** First characters of case-sensitive strings, like operators */
export const ofStrings = (strings: string[]): string | undefined =>
  strings.includes('') ? undefined : strings.map(s => s[0]).join('');

/** First characters of keywords, which are not case-sensitive */
export const ofWords = (words: string[]): string | undefined =>
  // Some non-ASCII characters are equal to an ASCII letter when ignoring the case
  words.every(word => word !== '' && isAscii(word))
    ? words.map(word => bothCases(word[0])).join('')
    : undefined;

const ofPrefixedQuote = ({ quote, prefixes, requirePrefix }: PrefixedQuoteType) => {
  const prefixChars = prefixes.map(prefix => bothCases(prefix.charAt(0))).join('');
  const canStartWithQuote = !requirePrefix || prefixes.length === 0 || prefixes.includes('');
  return canStartWithQuote ? prefixChars + quoteFirstChars[quote] : prefixChars;
};

/** First characters of quoted strings, quoted identifiers and variables */
export const ofQuotes = (quoteTypes: (QuoteType | VariableType)[]): string | undefined => {
  if (quoteTypes.length === 0) {
    return undefined;
  }
  let chars = '';
  for (const quoteType of quoteTypes) {
    if (typeof quoteType === 'string') {
      chars += quoteFirstChars[quoteType];
    } else if ('regex' in quoteType) {
      return undefined;
    } else {
      chars += ofPrefixedQuote(quoteType);
    }
  }
  return chars;
};

/** First characters of identifiers */
export const ofIdentifiers = ({ first = '', allowFirstCharNumber }: IdentChars = {}):
  | string
  | undefined => {
  // The characters are used inside [] of a regex, where a dash can form a range
  if (first.includes('-')) {
    return undefined;
  }
  return LETTERS + '_' + first + (allowFirstCharNumber ? DIGITS : '');
};

/** First characters of numbers */
export const ofNumbers = (underscoresInNumbers?: boolean): string =>
  DIGITS + '-.' + (underscoresInNumbers ? '_' : '');
