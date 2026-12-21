import * as allDialects from '../../src/allDialects.js';
import { createRuleLookup } from '../../src/lexer/createRuleLookup.js';
import * as firstChars from '../../src/lexer/firstChars.js';
import { TokenType } from '../../src/lexer/token.js';
import Tokenizer from '../../src/lexer/Tokenizer.js';
import TokenizerEngine, { TokenRule } from '../../src/lexer/TokenizerEngine.js';

const VISIBLE_CHARS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));

// Text to add after each character to form various tokens
const SUFFIXES = [
  '',
  'a',
  '1',
  '.5',
  '_1',
  ' 1',
  "'x'",
  '"x"',
  '`x`',
  "&'x'",
  '&"x"',
  "r'x'",
  "'[x]'",
  "''x'''",
  '""x"""',
  'x"',
  "x'",
  'x`',
  'x]',
  'x}',
  'x$ y $x$',
  '$ y $$',
  '{x}',
  '@x',
  '*x*/',
  '-x',
  'restrict x',
  'x:Int}',
];

describe('First characters of tokens', () => {
  Object.entries(allDialects).forEach(([name, { tokenizerOptions }]) => {
    // Access to private methods, as the rules can't be seen from the outside
    const tokenizer = new Tokenizer(tokenizerOptions, name) as any;
    const rules: TokenRule[] = [
      ...tokenizer.buildRulesBeforeParams(tokenizerOptions),
      ...tokenizer.buildParamRules(tokenizerOptions, {}),
      ...tokenizer.buildRulesAfterParams(tokenizerOptions),
    ];

    const words = [
      ...tokenizerOptions.reservedSelect,
      ...tokenizerOptions.reservedClauses,
      ...tokenizerOptions.reservedSetOperations,
      ...tokenizerOptions.reservedJoins,
      ...(tokenizerOptions.reservedKeywordPhrases ?? []),
      ...(tokenizerOptions.reservedDataTypePhrases ?? []),
      ...tokenizerOptions.reservedFunctionNames,
      ...tokenizerOptions.reservedDataTypes,
      ...tokenizerOptions.reservedKeywords,
      ...(tokenizerOptions.operators ?? []),
      ...(tokenizerOptions.propertyAccessOperators ?? []),
      'CASE',
      'END',
      'BETWEEN',
      'WHEN',
      'ELSE',
      'THEN',
      'AND',
      'OR',
      'XOR',
      'OPERATOR(+)',
      '/* sql-formatter-disable */',
    ];
    const samples = [
      ...VISIBLE_CHARS.flatMap(char => SUFFIXES.map(suffix => char + suffix)),
      ...words,
      ...words.map(word => word.toLowerCase()),
    ];

    it(`are complete for each rule of ${name}`, () => {
      const missing: string[] = [];
      for (const { type, regex, firstChars: chars } of rules) {
        if (chars !== undefined) {
          for (const sample of samples) {
            regex.lastIndex = 0;
            if (sample.charCodeAt(0) < 128 && regex.exec(sample) && !chars.includes(sample[0])) {
              missing.push(`${type}: ${sample}`);
            }
          }
        }
      }
      expect(missing).toEqual([]);
    });

    it(`don't change the tokens of ${name}`, () => {
      const tokenizeWith = (rulesToUse: TokenRule[], sql: string): unknown => {
        try {
          return new TokenizerEngine([createRuleLookup(rulesToUse)], name).tokenize(sql);
        } catch (e) {
          return (e as Error).message;
        }
      };
      const slowRules = rules.map(rule => ({ ...rule, firstChars: undefined }));
      // ſ and the Kelvin sign are equal to S and K when ignoring the case
      const nonAscii = ['ſelect 1', '\u212Aey', 'õun', '¬= 1', '日本 = 1'];
      const charSamples = samples.slice(0, VISIBLE_CHARS.length * SUFFIXES.length);

      for (const sql of [...charSamples, ...nonAscii]) {
        expect(tokenizeWith(rules, sql)).toEqual(tokenizeWith(slowRules, sql));
      }
    });
  });

  it('are unknown when they depend on a regex', () => {
    expect(firstChars.ofQuotes(['""-qq', { regex: 'x+' }])).toBeUndefined();
    expect(firstChars.ofIdentifiers({ first: '#-@' })).toBeUndefined();
  });

  it('are unknown when a word is empty or starts with non-ASCII character', () => {
    expect(firstChars.ofWords(['FOO', ''])).toBeUndefined();
    expect(firstChars.ofWords(['ſET'])).toBeUndefined();
    expect(firstChars.ofStrings(['+', ''])).toBeUndefined();
  });

  it('contain the quote only when prefix is optional', () => {
    expect(firstChars.ofQuotes([{ quote: "''-qq", prefixes: ['N'] }])).toBe("Nn'");
    expect(firstChars.ofQuotes([{ quote: "''-qq", prefixes: ['N'], requirePrefix: true }])).toBe(
      'Nn'
    );
  });

  it('are ignored for non-ASCII characters', () => {
    const rules = [{ type: TokenType.COMMA, regex: /,/y, firstChars: ',' }];
    const lookup = createRuleLookup(rules);
    expect(lookup(','.charCodeAt(0))).toEqual(rules);
    expect(lookup('x'.charCodeAt(0))).toEqual([]);
    expect(lookup('õ'.charCodeAt(0))).toEqual(rules);
  });
});
