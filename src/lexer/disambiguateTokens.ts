import { isReserved, Token, TokenType } from './token.js';

/**
 * Ensures that no keyword token (RESERVED_*) is preceded or followed by a dot (.)
 * or any other property-access operator.
 *
 * Ensures that all RESERVED_FUNCTION_NAME tokens are followed by "(".
 * If they're not, converts the token to IDENTIFIER.
 *
 * Converts RESERVED_DATA_TYPE tokens followed by "(" to RESERVED_PARAMETERIZED_DATA_TYPE.
 *
 * When IDENTIFIER or RESERVED_DATA_TYPE token is followed by "["
 * converts it to ARRAY_IDENTIFIER or ARRAY_KEYWORD accordingly.
 *
 * Converts a reserved word after AS to IDENTIFIER when that word cannot start
 * a clause there, leaving `CREATE TABLE t AS SELECT ...` alone.
 *
 * This is needed to avoid ambiguity in parser which expects function names
 * to always be followed by open-paren, and to distinguish between
 * array accessor `foo[1]` and array literal `[1, 2, 3]`.
 */
export function disambiguateTokens(tokens: Token[]): Token[] {
  const result: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type === TokenType.IDENTIFIER) {
      result.push(identToArrayIdent(token, nextNonCommentToken(tokens, i)));
    } else if (isReserved(token.type)) {
      // Look for the previous token from the already converted tokens,
      // because an AS next to a dot is not a keyword, but an identifier.
      const prevToken = prevNonCommentToken(result, i);
      const nextToken = nextNonCommentToken(tokens, i);
      result.push(disambiguateReserved(token, prevToken, nextToken));
    } else {
      result.push(token);
    }
  }
  return result;
}

const disambiguateReserved = (
  token: Token,
  prevToken: Token | undefined,
  nextToken: Token | undefined
): Token => {
  if (
    isPropertyName(prevToken, nextToken) ||
    isAliasAfterAs(token, prevToken) ||
    isFuncNameWithoutParen(token, nextToken)
  ) {
    return identToArrayIdent({ ...token, type: TokenType.IDENTIFIER, text: token.raw }, nextToken);
  }
  if (token.type === TokenType.RESERVED_DATA_TYPE && nextToken) {
    if (isOpenParen(nextToken)) {
      return { ...token, type: TokenType.RESERVED_PARAMETERIZED_DATA_TYPE };
    }
    if (isOpenBracket(nextToken)) {
      return { ...token, type: TokenType.ARRAY_KEYWORD };
    }
  }
  return token;
};

const isPropertyName = (prevToken: Token | undefined, nextToken: Token | undefined): boolean =>
  prevToken?.type === TokenType.PROPERTY_ACCESS_OPERATOR ||
  nextToken?.type === TokenType.PROPERTY_ACCESS_OPERATOR;

/**
 * Some dialects allow reserved words as aliases, as in `SELECT id AS set FROM tbl`.
 * Such a word is tokenized as a RESERVED_* token, which the parser then treats as
 * the start of a clause. Directly after AS it can only be an alias name, so we
 * convert it to IDENTIFIER.
 *
 * Only the token types that cannot legitimately follow AS are converted, leaving
 * `CREATE TABLE t AS SELECT ...` and `PREPARE foo AS UPDATE ...` working.
 */
const isAliasAfterAs = (token: Token, prevToken: Token | undefined): boolean =>
  prevToken !== undefined && isAsKeyword(prevToken) && canBeAliasAfterAs(token);

const isAsKeyword = (token: Token): boolean =>
  token.type === TokenType.RESERVED_KEYWORD && token.text === 'AS';

const canBeAliasAfterAs = (token: Token): boolean =>
  token.type === TokenType.RESERVED_SET_OPERATION ||
  token.type === TokenType.RESERVED_JOIN ||
  token.type === TokenType.LIMIT ||
  token.type === TokenType.BETWEEN ||
  token.type === TokenType.CASE ||
  token.type === TokenType.END ||
  token.type === TokenType.WHEN ||
  token.type === TokenType.ELSE ||
  token.type === TokenType.THEN ||
  token.type === TokenType.AND ||
  token.type === TokenType.OR ||
  token.type === TokenType.XOR ||
  // SET is the clause keyword used as an alias in #801. The other
  // RESERVED_CLAUSE words can follow AS for real (SELECT, VALUES, WITH,
  // INSERT, UPDATE, DELETE, EXECUTE, ...), so they stay keywords.
  (token.type === TokenType.RESERVED_CLAUSE && token.text === 'SET');

const isFuncNameWithoutParen = (token: Token, nextToken: Token | undefined): boolean =>
  token.type === TokenType.RESERVED_FUNCTION_NAME && !(nextToken && isOpenParen(nextToken));

const identToArrayIdent = (token: Token, nextToken: Token | undefined): Token =>
  nextToken && isOpenBracket(nextToken) ? { ...token, type: TokenType.ARRAY_IDENTIFIER } : token;

const prevNonCommentToken = (tokens: Token[], index: number): Token | undefined =>
  nextNonCommentToken(tokens, index, -1);

const nextNonCommentToken = (
  tokens: Token[],
  index: number,
  dir: -1 | 1 = 1
): Token | undefined => {
  let i = 1;
  while (tokens[index + i * dir] && isComment(tokens[index + i * dir])) {
    i++;
  }
  return tokens[index + i * dir];
};

const isOpenParen = (t: Token): boolean => t.type === TokenType.OPEN_PAREN && t.text === '(';

const isOpenBracket = (t: Token): boolean => t.type === TokenType.OPEN_PAREN && t.text === '[';

const isComment = (t: Token): boolean =>
  t.type === TokenType.BLOCK_COMMENT || t.type === TokenType.LINE_COMMENT;
