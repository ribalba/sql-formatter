import { RuleLookup, TokenRule } from './TokenizerEngine.js';

const ASCII_SIZE = 128;

/**
 * Creates a function that returns the rules that can match at the given character,
 * in their original order.
 *
 * For non-ASCII characters it returns all the rules.
 */
export const createRuleLookup = (rules: TokenRule[]): RuleLookup => {
  const rulesByCharCode = new Array<TokenRule[] | undefined>(ASCII_SIZE).fill(undefined);

  return (charCode: number): TokenRule[] => {
    if (charCode >= ASCII_SIZE) {
      return rules;
    }
    let matchingRules = rulesByCharCode[charCode];
    if (!matchingRules) {
      const char = String.fromCharCode(charCode);
      matchingRules = rules.filter(
        ({ firstChars }) => firstChars === undefined || firstChars.includes(char)
      );
      rulesByCharCode[charCode] = matchingRules;
    }
    return matchingRules;
  };
};
