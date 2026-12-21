import { Token, TokenType } from './token.js';
import * as regex from './regexFactory.js';
import * as firstChars from './firstChars.js';
import { ParamTypes, TokenizerOptions } from './TokenizerOptions.js';
import TokenizerEngine, { RuleLookup, TokenRule } from './TokenizerEngine.js';
import { createRuleLookup } from './createRuleLookup.js';
import { escapeRegExp, patternToRegex } from './regexUtil.js';
import { equalizeWhitespace, Optional } from '../utils.js';
import { NestedComment } from './NestedComment.js';

type OptionalTokenRule = Optional<TokenRule, 'regex'>;

export default class Tokenizer {
  private lookupBeforeParams: RuleLookup;
  private lookupAfterParams: RuleLookup;

  constructor(private cfg: TokenizerOptions, private dialectName: string) {
    this.lookupBeforeParams = createRuleLookup(this.buildRulesBeforeParams(cfg));
    this.lookupAfterParams = createRuleLookup(this.buildRulesAfterParams(cfg));
  }

  public tokenize(input: string, paramTypesOverrides: ParamTypes): Token[] {
    const ruleLookups = [
      this.lookupBeforeParams,
      createRuleLookup(this.buildParamRules(this.cfg, paramTypesOverrides)),
      this.lookupAfterParams,
    ];
    const tokens = new TokenizerEngine(ruleLookups, this.dialectName).tokenize(input);
    return this.cfg.postProcess ? this.cfg.postProcess(tokens) : tokens;
  }

  // These rules can be cached as they only depend on
  // the Tokenizer config options specified for each SQL dialect
  private buildRulesBeforeParams(cfg: TokenizerOptions): TokenRule[] {
    const lineCommentTypes = cfg.lineCommentTypes ?? ['--'];

    return this.validRules([
      {
        type: TokenType.DISABLE_COMMENT,
        regex:
          /(\/\* *sql-formatter-disable *\*\/[\s\S]*?(?:\/\* *sql-formatter-enable *\*\/|$))/uy,
        firstChars: '/',
      },
      {
        type: TokenType.BLOCK_COMMENT,
        regex: cfg.nestedBlockComments ? new NestedComment() : /(\/\*[^]*?\*\/)/uy,
        firstChars: '/',
      },
      {
        type: TokenType.LINE_COMMENT,
        regex: regex.lineComment(lineCommentTypes),
        firstChars: firstChars.ofStrings(lineCommentTypes),
      },
      {
        type: TokenType.QUOTED_IDENTIFIER,
        regex: regex.string(cfg.identTypes),
        firstChars: firstChars.ofQuotes(cfg.identTypes),
      },
      {
        type: TokenType.NUMBER,
        regex: cfg.underscoresInNumbers
          ? /(?:0x[0-9a-fA-F_]+|0b[01_]+|(?:-\s*)?(?:[0-9_]*\.[0-9_]+|[0-9_]+(?:\.[0-9_]*)?)(?:[eE][-+]?[0-9_]+(?:\.[0-9_]+)?)?)(?![\w\p{Alphabetic}])/uy
          : /(?:0x[0-9a-fA-F]+|0b[01]+|(?:-\s*)?(?:[0-9]*\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+(?:\.[0-9]+)?)?)(?![\w\p{Alphabetic}])/uy,
        firstChars: firstChars.ofNumbers(cfg.underscoresInNumbers),
      },
      // RESERVED_KEYWORD_PHRASE and RESERVED_DATA_TYPE_PHRASE  is matched before all other keyword tokens
      // to e.g. prioritize matching "TIMESTAMP WITH TIME ZONE" phrase over "WITH" clause.
      this.reservedWordRule(TokenType.RESERVED_KEYWORD_PHRASE, cfg.reservedKeywordPhrases ?? []),
      this.reservedWordRule(TokenType.RESERVED_DATA_TYPE_PHRASE, cfg.reservedDataTypePhrases ?? []),
      {
        type: TokenType.CASE,
        regex: /CASE\b/iuy,
        firstChars: 'Cc',
        text: toCanonical,
      },
      {
        type: TokenType.END,
        regex: /END\b/iuy,
        firstChars: 'Ee',
        text: toCanonical,
      },
      {
        type: TokenType.BETWEEN,
        regex: /BETWEEN\b/iuy,
        firstChars: 'Bb',
        text: toCanonical,
      },
      {
        type: TokenType.LIMIT,
        regex: cfg.reservedClauses.includes('LIMIT') ? /LIMIT\b/iuy : undefined,
        firstChars: 'Ll',
        text: toCanonical,
      },
      this.reservedWordRule(TokenType.RESERVED_CLAUSE, cfg.reservedClauses),
      this.reservedWordRule(TokenType.RESERVED_SELECT, cfg.reservedSelect),
      this.reservedWordRule(TokenType.RESERVED_SET_OPERATION, cfg.reservedSetOperations),
      {
        type: TokenType.WHEN,
        regex: /WHEN\b/iuy,
        firstChars: 'Ww',
        text: toCanonical,
      },
      {
        type: TokenType.ELSE,
        regex: /ELSE\b/iuy,
        firstChars: 'Ee',
        text: toCanonical,
      },
      {
        type: TokenType.THEN,
        regex: /THEN\b/iuy,
        firstChars: 'Tt',
        text: toCanonical,
      },
      this.reservedWordRule(TokenType.RESERVED_JOIN, cfg.reservedJoins),
      {
        type: TokenType.AND,
        regex: /AND\b/iuy,
        firstChars: 'Aa',
        text: toCanonical,
      },
      {
        type: TokenType.OR,
        regex: /OR\b/iuy,
        firstChars: 'Oo',
        text: toCanonical,
      },
      {
        type: TokenType.XOR,
        regex: cfg.supportsXor ? /XOR\b/iuy : undefined,
        firstChars: 'Xx',
        text: toCanonical,
      },
      ...(cfg.operatorKeyword
        ? [
            {
              type: TokenType.OPERATOR,
              regex: /OPERATOR *\([^)]+\)/iuy,
              firstChars: 'Oo',
            },
          ]
        : []),
      this.reservedWordRule(TokenType.RESERVED_FUNCTION_NAME, cfg.reservedFunctionNames),
      this.reservedWordRule(TokenType.RESERVED_DATA_TYPE, cfg.reservedDataTypes),
      this.reservedWordRule(TokenType.RESERVED_KEYWORD, cfg.reservedKeywords),
      // Match strings before parameters,
      // this will ensure we match $foo$...$foo$ strings before $foo parameters.
      {
        type: TokenType.STRING,
        regex: regex.string(cfg.stringTypes),
        firstChars: firstChars.ofQuotes(cfg.stringTypes),
      },
    ]);
  }

  private reservedWordRule(type: TokenType, words: string[]): TokenRule {
    return {
      type,
      regex: regex.reservedWord(words, this.cfg.identChars),
      firstChars: firstChars.ofWords(words),
      text: toCanonical,
    };
  }

  // These rules can also be cached as they only depend on
  // the Tokenizer config options specified for each SQL dialect
  private buildRulesAfterParams(cfg: TokenizerOptions): TokenRule[] {
    const operators = [
      // standard operators
      '+',
      '-',
      '/',
      '>',
      '<',
      '=',
      '<>',
      '<=',
      '>=',
      '!=',
      ...(cfg.operators ?? []),
    ];
    const propertyAccessOperators = ['.', ...(cfg.propertyAccessOperators ?? [])];

    return this.validRules([
      {
        type: TokenType.VARIABLE,
        regex: cfg.variableTypes ? regex.variable(cfg.variableTypes) : undefined,
        firstChars: firstChars.ofQuotes(cfg.variableTypes ?? []),
      },
      {
        type: TokenType.IDENTIFIER,
        regex: regex.identifier(cfg.identChars),
        firstChars: firstChars.ofIdentifiers(cfg.identChars),
      },
      { type: TokenType.DELIMITER, regex: /[;]/uy, firstChars: ';' },
      { type: TokenType.COMMA, regex: /[,]/y, firstChars: ',' },
      {
        type: TokenType.OPEN_PAREN,
        regex: regex.parenthesis('open', cfg.extraParens),
        firstChars: '([{',
      },
      {
        type: TokenType.CLOSE_PAREN,
        regex: regex.parenthesis('close', cfg.extraParens),
        firstChars: ')]}',
      },
      {
        type: TokenType.OPERATOR,
        regex: regex.operator(operators),
        firstChars: firstChars.ofStrings(operators),
      },
      { type: TokenType.ASTERISK, regex: /[*]/uy, firstChars: '*' },
      {
        type: TokenType.PROPERTY_ACCESS_OPERATOR,
        regex: regex.operator(propertyAccessOperators),
        firstChars: firstChars.ofStrings(propertyAccessOperators),
      },
    ]);
  }

  // These rules can't be blindly cached as the paramTypesOverrides object
  // can differ on each invocation of the format() function.
  private buildParamRules(cfg: TokenizerOptions, paramTypesOverrides: ParamTypes): TokenRule[] {
    // Each dialect has its own default parameter types (if any),
    // but these can be overriden by the user of the library.
    const paramTypes = {
      named: paramTypesOverrides?.named || cfg.paramTypes?.named || [],
      quoted: paramTypesOverrides?.quoted || cfg.paramTypes?.quoted || [],
      numbered: paramTypesOverrides?.numbered || cfg.paramTypes?.numbered || [],
      positional:
        typeof paramTypesOverrides?.positional === 'boolean'
          ? paramTypesOverrides.positional
          : cfg.paramTypes?.positional,
      custom: paramTypesOverrides?.custom || cfg.paramTypes?.custom || [],
    };

    return this.validRules([
      {
        type: TokenType.NAMED_PARAMETER,
        regex: regex.parameter(
          paramTypes.named,
          regex.identifierPattern(cfg.paramChars || cfg.identChars)
        ),
        firstChars: firstChars.ofStrings(paramTypes.named),
        key: v => v.slice(1),
      },
      {
        type: TokenType.QUOTED_PARAMETER,
        regex: regex.parameter(paramTypes.quoted, regex.stringPattern(cfg.identTypes)),
        firstChars: firstChars.ofStrings(paramTypes.quoted),
        key: v =>
          (({ tokenKey, quoteChar }) =>
            tokenKey.replace(new RegExp(escapeRegExp('\\' + quoteChar), 'gu'), quoteChar))({
            tokenKey: v.slice(2, -1),
            quoteChar: v.slice(-1),
          }),
      },
      {
        type: TokenType.NUMBERED_PARAMETER,
        regex: regex.parameter(paramTypes.numbered, '[0-9]+'),
        firstChars: firstChars.ofStrings(paramTypes.numbered),
        key: v => v.slice(1),
      },
      {
        type: TokenType.POSITIONAL_PARAMETER,
        regex: paramTypes.positional ? /[?]/y : undefined,
        firstChars: '?',
      },
      ...paramTypes.custom.map(
        (customParam): TokenRule => ({
          type: TokenType.CUSTOM_PARAMETER,
          regex: patternToRegex(customParam.regex),
          key: customParam.key ?? (v => v),
        })
      ),
    ]);
  }

  // filters out rules for token types whose regex is undefined
  private validRules(rules: OptionalTokenRule[]): TokenRule[] {
    return rules.filter((rule): rule is TokenRule => Boolean(rule.regex));
  }
}

/**
 * Converts keywords (and keyword sequences) to canonical form:
 * - in uppercase
 * - single spaces between words
 */
const toCanonical = (v: string) => equalizeWhitespace(v.toUpperCase());
