import nearley from 'nearley';

import * as allDialects from '../../src/allDialects.js';
import { createDialect, DialectOptions } from '../../src/dialect.js';
import { disambiguateTokens } from '../../src/lexer/disambiguateTokens.js';
import { createEofToken, Token } from '../../src/lexer/token.js';
import { createParser } from '../../src/parser/createParser.js';
import EarleyParser from '../../src/parser/EarleyParser.js';
import grammar from '../../src/parser/grammar.js';
import LexerAdapter from '../../src/parser/LexerAdapter.js';

const validQueries = [
  '',
  ';',
  ';;',
  'foo; bar',
  '/* only a comment */',
  'SELECT',
  'SELECT *',
  'SELECT *, a.*, count(*) * 2 FROM t;',
  'SELECT a /* 1 */ . /* 2 */ b, c -- 3\n, /* 4 */ d FROM t /* 5 */ WHERE /* 6 */ x = 1;',
  'SELECT sqrt /* 1 */ (2), foo (3), foo(), ((1 + (2)) * 3) FROM (SELECT 1 UNION ALL SELECT 2) t',
  "INSERT INTO t (a, b) VALUES (1, 'x'), (-2, NULL); UPDATE t SET a = 1 WHERE b IN (1, 2, 3)",
  'SELECT x FROM t WHERE a BETWEEN 1 AND 2 AND b BETWEEN /* 1 */ c + 1 /* 2 */ AND /* 3 */ d OR e',
  'SELECT CASE WHEN a AND b THEN 1 WHEN c = 2 THEN d * 2 ELSE /* 1 */ 3 END FROM t',
  'SELECT CASE /* 1 */ a + b /* 2 */ WHEN 1 THEN CASE c WHEN 2 THEN 3 END END, CASE END',
  'SELECT a FROM t ORDER BY a LIMIT 10',
  'SELECT a FROM t LIMIT /* 1 */ 5 + 5 /* 2 */, 10; SELECT 1',
  'CREATE TABLE t (id INT NOT NULL, name VARCHAR(20) DEFAULT 1, d DECIMAL /* 1 */ (10, 2));',
  'SELECT a FROM b LEFT JOIN c ON b.id = c.id AND b.x > 2 INNER JOIN d USING (id)',
  'SELECT a WHEN b THEN c ELSE d END',
];
const bracketQueries = [
  'SELECT arr[1], arr /* 1 */ [i + 1], t.arr[2], [1, 2, [3]], []',
  'SELECT INT[], a.b[1].c FROM t[1]',
];
// Some of these are valid in dialects without LIMIT clause
const invalidQueries = [
  'SELECT (',
  'SELECT )',
  'SELECT (a;',
  'SELECT foo.+;',
  'SELECT foo.;',
  'SELECT a BETWEEN 1;',
  'SELECT CASE WHEN a THEN;',
  'SELECT CASE a',
  'LIMIT;',
  'SELECT a FROM t LIMIT 1, ;',
  'SELECT 1; SELECT (2; SELECT 3',
];

describe('EarleyParser', () => {
  const tokenize = (sql: string, dialect: DialectOptions): Token[] => [
    ...disambiguateTokens(createDialect(dialect).tokenizer.tokenize(sql, {})),
    createEofToken(sql.length),
  ];

  const parseWithNearley = (sql: string, tokens: Token[]): any[] =>
    new nearley.Parser(nearley.Grammar.fromCompiled(grammar), {
      lexer: new LexerAdapter(() => tokens),
    }).feed(sql).results;

  const getResultOrError = (fn: () => unknown): unknown => {
    try {
      return fn();
    } catch (e) {
      return (e as Error).message;
    }
  };

  const parser = new EarleyParser(grammar);

  Object.entries(allDialects).forEach(([name, dialect]) => {
    const supportsBrackets = dialect.tokenizerOptions.extraParens?.includes('[]');

    it(`produces same results as Nearley for ${name}`, () => {
      for (const sql of supportsBrackets ? [...validQueries, ...bracketQueries] : validQueries) {
        const tokens = tokenize(sql, dialect);
        const results = parser.parse(tokens);
        expect(results).toHaveLength(1);
        expect(results).toEqual(parseWithNearley(sql, tokens));
      }
    });

    it(`rejects the same queries as Nearley for ${name}, with the same error message`, () => {
      const { tokenizer } = createDialect(dialect);
      const errors: string[] = [];
      for (const sql of invalidQueries) {
        const tokens = tokenize(sql, dialect);
        const expected = getResultOrError(() => parseWithNearley(sql, tokens)[0]);
        expect(getResultOrError(() => createParser(tokenizer).parse(sql, {}))).toEqual(expected);
        if (typeof expected === 'string') {
          expect(parser.parse(tokens)).toEqual([]);
          errors.push(expected);
        }
      }
      expect(errors.length).toBeGreaterThanOrEqual(invalidQueries.length - 2);
    });
  });

  it('keeps no state between the calls', () => {
    const { sql } = allDialects;
    const tokens = tokenize('SELECT a, (b) FROM c;', sql);
    const before = parser.parse(tokens);
    parser.parse(tokenize('SELECT (', sql));
    expect(parser.parse(tokens)).toEqual(before);
  });
});
