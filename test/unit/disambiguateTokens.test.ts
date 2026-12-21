import { postgresql } from '../../src/allDialects.js';
import { createDialect } from '../../src/dialect.js';
import { disambiguateTokens } from '../../src/lexer/disambiguateTokens.js';

describe('disambiguateTokens()', () => {
  const tokenize = (sql: string) => createDialect(postgresql).tokenizer.tokenize(sql, {});

  // Type and text of all the tokens, except comments
  const disambiguate = (sql: string): string[] =>
    disambiguateTokens(tokenize(sql))
      .filter(token => token.type !== 'BLOCK_COMMENT')
      .map(({ type, text }) => `${type} ${text}`);

  it('converts keywords next to a dot to identifiers', () => {
    expect(disambiguate('set.from')).toEqual([
      'IDENTIFIER set',
      'PROPERTY_ACCESS_OPERATOR .',
      'IDENTIFIER from',
    ]);
    expect(disambiguate('set /* 1 */ . /* 2 */ /* 3 */ from')).toEqual([
      'IDENTIFIER set',
      'PROPERTY_ACCESS_OPERATOR .',
      'IDENTIFIER from',
    ]);
  });

  it('converts keyword after a dot to array identifier when followed by [', () => {
    expect(disambiguate('t.set /* 1 */ [').slice(2)).toEqual([
      'ARRAY_IDENTIFIER set',
      'OPEN_PAREN [',
    ]);
  });

  it('converts keywords after AS to identifiers', () => {
    expect(disambiguate('as set')).toEqual(['RESERVED_KEYWORD AS', 'IDENTIFIER set']);
    expect(disambiguate('as /* 1 */ end')).toEqual(['RESERVED_KEYWORD AS', 'IDENTIFIER end']);
    expect(disambiguate('as set [')).toEqual([
      'RESERVED_KEYWORD AS',
      'ARRAY_IDENTIFIER set',
      'OPEN_PAREN [',
    ]);
    expect(disambiguate('as from')).toEqual(['RESERVED_KEYWORD AS', 'RESERVED_CLAUSE FROM']);
  });

  it('does not convert keywords after AS that is itself an identifier', () => {
    expect(disambiguate('t.as set').slice(2)).toEqual(['IDENTIFIER as', 'RESERVED_CLAUSE SET']);
  });

  it('converts function names without parenthesis to identifiers', () => {
    expect(disambiguate('count')).toEqual(['IDENTIFIER count']);
    expect(disambiguate('count +')).toEqual(['IDENTIFIER count', 'OPERATOR +']);
    expect(disambiguate('count [')).toEqual(['ARRAY_IDENTIFIER count', 'OPEN_PAREN [']);
    expect(disambiguate('count /* 1 */ (')).toEqual([
      'RESERVED_FUNCTION_NAME COUNT',
      'OPEN_PAREN (',
    ]);
  });

  it('converts data types in front of parenthesis', () => {
    expect(disambiguate('int')).toEqual(['RESERVED_DATA_TYPE INT']);
    expect(disambiguate('int /* 1 */ [')).toEqual(['ARRAY_KEYWORD INT', 'OPEN_PAREN [']);
    expect(disambiguate('varchar /* 1 */ (')).toEqual([
      'RESERVED_PARAMETERIZED_DATA_TYPE VARCHAR',
      'OPEN_PAREN (',
    ]);
  });

  it('converts identifiers in front of [', () => {
    expect(disambiguate('foo [')).toEqual(['ARRAY_IDENTIFIER foo', 'OPEN_PAREN [']);
    expect(disambiguate('foo (')).toEqual(['IDENTIFIER foo', 'OPEN_PAREN (']);
  });

  it('does not modify the original tokens', () => {
    const tokens = tokenize('t.set[1] as end');
    const before = JSON.stringify(tokens);
    const result = disambiguateTokens(tokens);
    expect(result).not.toBe(tokens);
    expect(JSON.stringify(tokens)).toBe(before);
  });
});
