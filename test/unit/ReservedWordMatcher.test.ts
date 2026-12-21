import * as allDialects from '../../src/allDialects.js';
import { reservedWord } from '../../src/lexer/regexFactory.js';
import { ReservedWordMatcher, WordReader } from '../../src/lexer/ReservedWordMatcher.js';
import { RegExpLike } from '../../src/lexer/TokenizerEngine.js';

// Text that follows the keyword. Includes the additional identifier characters
// of all dialects and ſ and Kelvin sign, which are equal to S and K when ignoring the case.
const SUFFIXES = ['', ' ', '(', '.x', '$', '#', '@', '-x', '_', '1', 'õ', 'ſ', '\u212A'];

describe('ReservedWordMatcher', () => {
  const matchAt = (regex: RegExpLike, input: string, index: number): string | undefined => {
    regex.lastIndex = index;
    return regex.exec(input)?.[0];
  };

  Object.entries(allDialects).forEach(([name, { tokenizerOptions }]) => {
    const { reservedFunctionNames, reservedDataTypes, reservedKeywords, identChars } =
      tokenizerOptions;

    it(`matches the same as regex for all words of ${name}`, () => {
      const wordReader = new WordReader();
      const allWords = [...reservedFunctionNames, ...reservedDataTypes, ...reservedKeywords];
      const differences: string[] = [];

      for (const words of [reservedFunctionNames, reservedDataTypes, reservedKeywords]) {
        const regex = reservedWord([...words], identChars);
        const matcher = new ReservedWordMatcher(words, identChars, wordReader);

        const compare = (input: string) => {
          if (matchAt(matcher, input, 1) !== matchAt(regex, input, 1)) {
            differences.push(input);
          }
        };
        words.forEach(word => SUFFIXES.forEach(suffix => compare(` ${word}${suffix}`)));
        allWords.forEach(word => {
          compare(` ${word.toLowerCase()} x`);
          compare(` ${word.slice(0, -1)} x`);
          compare(` ${word.replace(/ /g, ' \n ')} x`);
        });
      }
      expect(differences).toEqual([]);
    });
  });

  it('prefers longer keyword', () => {
    const matcher = new ReservedWordMatcher(['DOUBLE', 'DOUBLE PRECISION', 'NET', 'NET.HOST']);
    expect(matchAt(matcher, 'double  precision', 0)).toBe('double  precision');
    expect(matchAt(matcher, 'double precisions', 0)).toBe('double');
    expect(matchAt(matcher, 'net.host(1)', 0)).toBe('net.host');
    expect(matchAt(matcher, 'net.foo(1)', 0)).toBe('net');
  });

  it('supports characters that are equal to ASCII letters when ignoring the case', () => {
    const matcher = new ReservedWordMatcher(['SET', 'KEYS', 'TASK']);
    expect(matchAt(matcher, 'ſet', 0)).toBe('ſet');
    expect(matchAt(matcher, '\u212Aeyſ', 0)).toBe('\u212Aeyſ');
    expect(matchAt(matcher, 'taſk', 0)).toBe('taſk');
    expect(matchAt(matcher, 'setſ', 0)).toBeUndefined();
  });

  it('never matches when there are no keywords', () => {
    const matcher = new ReservedWordMatcher([]);
    expect(matchAt(matcher, 'foo', 0)).toBeUndefined();
    expect(matchAt(matcher, '+', 0)).toBeUndefined();
  });

  it('gives correct result when word reader is shared', () => {
    const wordReader = new WordReader();
    const first = new ReservedWordMatcher(['FOO'], {}, wordReader);
    const second = new ReservedWordMatcher(['BAR'], {}, wordReader);
    expect(matchAt(first, 'foo bar', 0)).toBe('foo');
    expect(matchAt(second, 'foo bar', 0)).toBeUndefined();
    expect(matchAt(second, 'foo bar', 4)).toBe('bar');
    expect(matchAt(second, 'bar foo', 4)).toBeUndefined();
    expect(matchAt(first, 'bar foo', 4)).toBe('foo');
  });
});
