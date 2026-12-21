import nearley from 'nearley';

import Tokenizer from '../lexer/Tokenizer.js';
import { disambiguateTokens } from '../lexer/disambiguateTokens.js';
import { ParamTypes } from '../lexer/TokenizerOptions.js';
import { StatementNode } from './ast.js';
import grammar from './grammar.js';
import EarleyParser from './EarleyParser.js';
import LexerAdapter from './LexerAdapter.js';
import { createEofToken, Token } from '../lexer/token.js';

const { Parser: NearleyParser, Grammar } = nearley;

export interface Parser {
  parse(sql: string, paramTypesOverrides: ParamTypes): StatementNode[];
}

// The parser only depends on the grammar and keeps no state between the calls of parse()
let earleyParser: EarleyParser | undefined;

/**
 * Creates a parser object which wraps the setup of the actual parser
 */
export function createParser(tokenizer: Tokenizer): Parser {
  return {
    parse: (sql: string, paramTypes: ParamTypes) => {
      const tokens = [
        ...disambiguateTokens(tokenizer.tokenize(sql, paramTypes)),
        createEofToken(sql.length),
      ];

      earleyParser ??= new EarleyParser(grammar);
      const results = earleyParser.parse(tokens);

      return results.length === 1 ? results[0] : parseWithNearley(sql, tokens);
    },
  };
}

/**
 * Parses with the original Nearley parser.
 * It's slower, but produces detailed error messages for SQL that can't be parsed.
 */
function parseWithNearley(sql: string, tokens: Token[]): StatementNode[] {
  const lexer = new LexerAdapter(() => tokens);
  const parser = new NearleyParser(Grammar.fromCompiled(grammar), { lexer });
  const { results } = parser.feed(sql);

  if (results.length === 1) {
    return results[0];
  } else if (results.length === 0) {
    // Ideally we would report a line number where the parser failed,
    // but I haven't found a way to get this info from Nearley :(
    throw new Error('Parse error: Invalid SQL');
  } else {
    throw new Error(`Parse error: Ambiguous grammar\n${JSON.stringify(results, undefined, 2)}`);
  }
}
