import { mysql, postgresql } from '../../src/allDialects.js';
import { createDialect, DialectOptions } from '../../src/dialect.js';
import { createParser } from '../../src/parser/createParser.js';

// All parsers use the same Grammar object, so no parse may influence a later one.
describe('Parsers with shared grammar', () => {
  const parse = (sql: string, dialect: DialectOptions) =>
    createParser(createDialect(dialect).tokenizer).parse(sql, {});

  const getError = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error('Expected an error');
  };

  const validSql = 'SELECT a, count(*) FROM (SELECT 1) t WHERE x BETWEEN 1 AND 2; SELECT 2';

  it('gives the same result after parsing other SQL with another dialect', () => {
    const before = JSON.stringify(parse(validSql, postgresql));
    parse('INSERT INTO t VALUES (1, 2)', mysql);
    expect(JSON.stringify(parse(validSql, postgresql))).toBe(before);
  });

  it('gives the same result after a syntax error', () => {
    const before = JSON.stringify(parse(validSql, postgresql));
    expect(() => parse('SELECT (', postgresql)).toThrow('Parse error at token: «EOF»');
    expect(JSON.stringify(parse(validSql, postgresql))).toBe(before);
  });

  it('gives the same error message each time', () => {
    const before = getError(() => parse('SELECT foo.+;', postgresql));
    parse(validSql, mysql);
    expect(getError(() => parse('SELECT foo.+;', postgresql))).toBe(before);
  });

  it('supports parsers that exist at the same time', () => {
    const first = createParser(createDialect(postgresql).tokenizer);
    const second = createParser(createDialect(mysql).tokenizer);
    const secondResult = second.parse('SELECT 2', {});
    expect(first.parse('SELECT 1', {})).toEqual(parse('SELECT 1', postgresql));
    expect(secondResult).toEqual(parse('SELECT 2', mysql));
  });
});
