import ExpressionFormatter from '../../src/formatter/ExpressionFormatter.js';
import { WS } from '../../src/formatter/Layout.js';
import { ParenthesisNode } from '../../src/parser/ast.js';
import { format, FormatOptionsWithLanguage } from '../../src/sqlFormatter.js';

// The original algorithm, which tries out each nested parenthesis in a separate layout.
// Supports only the standard indentStyle.
function formatParenthesisSeparately(this: any, node: ParenthesisNode) {
  const inlineLayout = this.formatInlineExpression(node.children, node.openParen);

  if (inlineLayout) {
    this.layout.add(node.openParen);
    this.layout.add(...inlineLayout.getLayoutItems());
    this.layout.add(WS.NO_SPACE, node.closeParen, WS.SPACE);
  } else {
    this.layout.add(node.openParen, WS.NEWLINE);
    this.layout.indentation.increaseBlockLevel();
    this.layout.add(WS.INDENT);
    this.layout = this.formatSubExpression(node.children, node.openParen);
    this.layout.indentation.decreaseBlockLevel();
    this.layout.add(WS.NEWLINE, WS.INDENT, node.closeParen, WS.SPACE);
  }
}

const formatSeparately = (sql: string, cfg: FormatOptionsWithLanguage): string => {
  const prototype = ExpressionFormatter.prototype as any;
  const original = prototype.formatParenthesis;
  prototype.formatParenthesis = formatParenthesisSeparately;
  try {
    return format(sql, cfg);
  } finally {
    prototype.formatParenthesis = original;
  }
};

const queries = [
  'SELECT (a + (b * (c - ?)) + (d / ?)), foo(?, bar(?, (?)), ?) FROM t WHERE x IN (?, (?), ?)',
  'SELECT ((((((a)))))), (), (()), ((), (?)), f(g(h(?, 1), 2), 3)',
  'SELECT (a - -b), (a - (b - -c)), ((a - -b) - -(c - -d)), (((a - - b) - - c) - - ?)',
  'SELECT (a /* one */ + (/* two */ b /* three */) /* four */), (a + (b -- five\n + c))',
  'SELECT (a + (/* six\n seven */ b)), (a + (\n/* eight */ b + (c)))',
  'SELECT (a BETWEEN (b + 1) AND (c + (?))), (CASE WHEN (a) THEN (b + ?) END), (a AND (b OR c))',
  'SELECT x[1 + (y[2:(3)])], (a.b[(c.d)]::int[]), CAST((a) AS DECIMAL(10, (2)))',
  'INSERT INTO t (a, b) VALUES (1, (SELECT (?) FROM (SELECT ?) s)), ((a), (b, (c, ?)))',
];

const options: FormatOptionsWithLanguage[] = [
  {},
  { denseOperators: true },
  { logicalOperatorNewline: 'after', keywordCase: 'upper' },
];

describe('Nested parentheses in a single line', () => {
  // Values of different length, so that using a wrong one gets noticed
  const params = Array.from({ length: 10 }, (_, i) => `${i}`.repeat(i + 1));

  queries.forEach(sql => {
    it(`are formatted the same as when tried out separately: ${sql}`, () => {
      for (const option of options) {
        for (let expressionWidth = 1; expressionWidth <= 80; expressionWidth++) {
          const cfg: FormatOptionsWithLanguage = {
            ...option,
            language: 'postgresql',
            expressionWidth,
            params,
            paramTypes: { positional: true },
          };
          expect(format(sql, cfg)).toBe(formatSeparately(sql, cfg));
        }
      }
    });
  });

  it('are kept on one line only when the outer parenthesis fits', () => {
    expect(format('SELECT (a + (b + c))', { expressionWidth: 11 })).toBe(
      ['SELECT', '  (', '    a + (b + c)', '  )'].join('\n')
    );
    expect(format('SELECT (a + (b + c))', { expressionWidth: 12 })).toBe(
      ['SELECT', '  (a + (b + c))'].join('\n')
    );
  });
});
