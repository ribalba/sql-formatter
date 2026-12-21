import * as allDialects from '../../src/allDialects.js';
import { expandSinglePhrase } from '../../src/expandPhrases.js';
import { reservedWord } from '../../src/lexer/regexFactory.js';
import { sortByLengthDesc } from '../../src/utils.js';

describe('sortByLengthDesc()', () => {
  it('sorts longer strings first and strings of the same length by character codes', () => {
    expect(sortByLengthDesc(['B', 'AB', 'A_', 'AA', 'ABC', 'A', 'AB'])).toEqual([
      'ABC',
      'AA',
      'AB',
      'AB',
      'A_',
      'A',
      'B',
    ]);
  });
});

describe('Regex of reserved words', () => {
  Object.entries(allDialects).forEach(([name, { tokenizerOptions }]) => {
    it(`matches the longest possible word in ${name}`, () => {
      const wrong: string[] = [];
      for (const words of [
        tokenizerOptions.reservedClauses,
        tokenizerOptions.reservedJoins,
        tokenizerOptions.reservedKeywordPhrases ?? [],
        tokenizerOptions.reservedDataTypes,
        tokenizerOptions.reservedFunctionNames,
        tokenizerOptions.reservedKeywords,
      ]) {
        const regex = reservedWord([...words], tokenizerOptions.identChars);
        // Words that don't end with a word character depend on the text that follows
        for (const word of words.filter(w => /^\w(.*\w)?$/.test(w))) {
          regex.lastIndex = 0;
          if (regex.exec(word)?.[0] !== word) {
            wrong.push(word);
          }
        }
      }
      expect(wrong).toEqual([]);
    });
  });
});

describe('expandSinglePhrase()', () => {
  it('throws error when encountering unexpected character', () => {
    expect(() => expandSinglePhrase('CREATE-TABLE')).toThrow('Unexpected "-"');
  });

  it('continues correctly after an error', () => {
    expect(() => expandSinglePhrase('CREATE [TABLE')).toThrow('Unbalanced parenthesis');
    expect(expandSinglePhrase('A [B] C')).toEqual(['A C', 'A B C']);
  });
});
