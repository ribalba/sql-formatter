import { Token } from '../lexer/token.js';

// The parts of a Nearley-compiled grammar that are needed for parsing
type GrammarSymbol = string | { literal: any } | { type: any } | { test: (token: any) => boolean };

interface GrammarRule {
  name: string;
  symbols: GrammarSymbol[];
  postprocess?: (data: any[]) => any;
}

export interface CompiledGrammar {
  ParserRules: GrammarRule[];
  ParserStart: string;
}

interface State {
  item: number; // Grammar rule together with a position inside it
  reference: number; // Index of the column where this rule was started
  wantedBy: State[]; // States that are waiting for this rule to complete
  left: State | undefined; // The same rule, one position earlier
  child: unknown; // Data of the symbol between the left state and this one
}

// Special values in the itemSymbols array. All others are nonterminal IDs.
const TERMINAL = -1;
const COMPLETE = -2;

// Pseudo-terminal that represents the end of the token list
const END = '';

const typeTerminal = (type: string) => `%${type}`;
const literalTerminal = (literal: string) => `"${literal}`;

/**
 * Earley parser for grammars compiled with Nearley. Produces the same results as Nearley itself.
 *
 * The difference is that it looks at the next token before adding a state to the parse table.
 * Nearley adds a state for every alternative that's possible at the current position,
 * and discards most of these when it gets to the next token.
 * Here we never create the states that the next token could not continue.
 *
 * It doesn't report syntax errors, but simply returns an empty array of results.
 * It also doesn't support regex symbols and the reject parameter of postprocessors.
 */
export default class EarleyParser {
  // An item is a position inside a grammar rule. All items are numbered consecutively,
  // so advancing by one symbol inside a rule means incrementing the item number.
  private itemRules: GrammarRule[] = [];
  private itemSymbols: number[] = [];
  // For each item, the nonterminal that its rule defines
  private itemNonterminals: number[] = [];
  // For each item, the terminals that can come next when the item is part of a valid parse
  private itemLookaheads: Set<string>[];
  // For each nonterminal, the first items of its rules
  private firstItems: number[][] = [];
  private start: number;

  private literals = new Set<string>();
  // Caches for getAllowedItems()
  private allowedByType = new Map<string, Uint8Array>();
  private allowedByLiteral = new Map<string, Uint8Array>();

  constructor({ ParserRules: rules, ParserStart: startName }: CompiledGrammar) {
    const nonterminals = new Map<string, number>();
    for (const { name } of rules) {
      if (!nonterminals.has(name)) {
        nonterminals.set(name, nonterminals.size);
        this.firstItems.push([]);
      }
    }
    const getNonterminal = (name: string): number => {
      const nonterminal = nonterminals.get(name);
      if (nonterminal === undefined) {
        throw new Error(`Undefined grammar rule: ${name}`);
      }
      return nonterminal;
    };

    for (const rule of rules) {
      const nonterminal = getNonterminal(rule.name);
      this.firstItems[nonterminal].push(this.itemSymbols.length);
      for (const symbol of rule.symbols) {
        this.itemSymbols.push(typeof symbol === 'string' ? getNonterminal(symbol) : TERMINAL);
        if (typeof symbol === 'object' && 'literal' in symbol) {
          this.literals.add(symbol.literal);
        }
      }
      this.itemSymbols.push(COMPLETE);
      for (let i = 0; i <= rule.symbols.length; i++) {
        this.itemRules.push(rule);
        this.itemNonterminals.push(nonterminal);
      }
    }
    this.itemLookaheads = buildLookaheads(rules, startName);
    this.start = getNonterminal(startName);
  }

  /**
   * Returns all possible parses of the given tokens.
   * That's an empty array when the tokens don't match the grammar.
   */
  public parse(tokens: Token[]): any[] {
    const { itemRules, itemSymbols, itemNonterminals, firstItems } = this;
    const results: any[] = [];

    // These describe the current column of the parse table:
    let allowed = this.getAllowedItems(tokens[0]);
    let states: State[] = [];
    // States that expect a token
    let scannable: State[] = [];
    // States that expect a nonterminal, indexed by that nonterminal
    const wants = new Array<State[] | undefined>(firstItems.length).fill(undefined);
    // Data of nonterminals that were completed without consuming any tokens
    const nulls = new Array<unknown[] | undefined>(firstItems.length).fill(undefined);
    // Nonterminals for which the two arrays above are filled
    let predicted: number[] = [];

    const predict = (nonterminal: number, wantedBy: State[], reference: number) => {
      wants[nonterminal] = wantedBy;
      predicted.push(nonterminal);
      for (const item of firstItems[nonterminal]) {
        if (allowed[item]) {
          states.push({ item, reference, wantedBy, left: undefined, child: undefined });
        }
      }
    };

    const advance = (left: State, child: unknown) => {
      const item = left.item + 1;
      if (allowed[item]) {
        states.push({ item, reference: left.reference, wantedBy: left.wantedBy, left, child });
      }
    };

    predict(this.start, [], 0);

    for (let index = 0; ; index++) {
      // More states get added during the iteration
      for (let s = 0; s < states.length; s++) {
        const state = states[s];
        const { item, wantedBy } = state;
        const symbol = itemSymbols[item];

        if (symbol === COMPLETE) {
          const rule = itemRules[item];
          const children = collectChildren(state, rule.symbols.length);
          const data = rule.postprocess ? rule.postprocess(children) : children;

          for (let i = wantedBy.length - 1; i >= 0; i--) {
            advance(wantedBy[i], data);
          }

          const nonterminal = itemNonterminals[item];
          if (state.reference === index) {
            // For completing the states that will want this nonterminal later in this column
            const completed = nulls[nonterminal];
            if (completed) {
              completed.push(data);
            } else {
              nulls[nonterminal] = [data];
            }
          }
          if (nonterminal === this.start && index === tokens.length) {
            results.push(data);
          }
        } else if (symbol === TERMINAL) {
          scannable.push(state);
        } else {
          const wanting = wants[symbol];
          if (wanting) {
            wanting.push(state);
            const completed = nulls[symbol];
            if (completed) {
              for (const data of completed) {
                advance(state, data);
              }
            }
          } else {
            predict(symbol, [state], index);
          }
        }
      }

      if (index === tokens.length || scannable.length === 0) {
        return results;
      }

      // Move on to the next column
      const expectant = scannable;
      allowed = this.getAllowedItems(tokens[index + 1]);
      states = [];
      scannable = [];
      for (const nonterminal of predicted) {
        wants[nonterminal] = undefined;
        nulls[nonterminal] = undefined;
      }
      predicted = [];
      // No need to compare with the token, the lookahead has already done it
      for (let i = expectant.length - 1; i >= 0; i--) {
        advance(expectant[i], tokens[index]);
      }
    }
  }

  // Returns an array which contains 1 for each item that can be followed by the given token
  private getAllowedItems(token: Token | undefined): Uint8Array {
    if (!token) {
      return this.cachedAllowedItems(this.allowedByType, END, [END]);
    }
    if (this.literals.has(token.text)) {
      // The type matters as well, as in Nearley a literal matches the text of any type of token
      return this.cachedAllowedItems(this.allowedByLiteral, `${token.type} ${token.text}`, [
        typeTerminal(token.type),
        literalTerminal(token.text),
      ]);
    }
    return this.cachedAllowedItems(this.allowedByType, token.type, [typeTerminal(token.type)]);
  }

  private cachedAllowedItems(
    cache: Map<string, Uint8Array>,
    key: string,
    terminals: string[]
  ): Uint8Array {
    let allowed = cache.get(key);
    if (!allowed) {
      allowed = Uint8Array.from(this.itemLookaheads, lookahead =>
        terminals.some(terminal => lookahead.has(terminal)) ? 1 : 0
      );
      cache.set(key, allowed);
    }
    return allowed;
  }
}

const collectChildren = (state: State, length: number): unknown[] => {
  const children = new Array<unknown>(length);
  let current: State | undefined = state;
  for (let i = length - 1; i >= 0 && current; i--) {
    children[i] = current.child;
    current = current.left;
  }
  return children;
};

const toTerminal = (symbol: Exclude<GrammarSymbol, string>): string => {
  if ('literal' in symbol) {
    return literalTerminal(symbol.literal);
  } else if ('type' in symbol) {
    return typeTerminal(symbol.type);
  } else {
    throw new Error('Regex symbols are not supported in grammar');
  }
};

/**
 * Finds the terminals that can come next at each position of each rule:
 *
 * - the ones that the rest of the rule can begin with (FIRST set)
 * - when the rest of the rule can be empty, also the ones that can follow the rule (FOLLOW set)
 */
const buildLookaheads = (rules: GrammarRule[], startName: string): Set<string>[] => {
  const nullable = new Set<string>();
  const first = new Map<string, Set<string>>();
  const follow = new Map<string, Set<string>>();
  for (const { name } of rules) {
    first.set(name, new Set());
    follow.set(name, new Set());
  }
  const getSet = (sets: Map<string, Set<string>>, name: string) => sets.get(name) as Set<string>;
  getSet(follow, startName).add(END);

  // Calls the callback for each position of the rule, from the end to the beginning,
  // with the terminals that can come next there. The set starts out with the given terminals.
  const walkBackwards = (
    { symbols }: GrammarRule,
    terminals: Set<string>,
    callback: (terminals: Set<string>, symbolBefore: GrammarSymbol | undefined) => void
  ) => {
    let next = terminals;
    callback(next, symbols[symbols.length - 1]);
    for (let i = symbols.length - 1; i >= 0; i--) {
      const symbol = symbols[i];
      if (typeof symbol !== 'string') {
        next = new Set([toTerminal(symbol)]);
      } else if (nullable.has(symbol)) {
        next = new Set([...next, ...getSet(first, symbol)]);
      } else {
        next = getSet(first, symbol);
      }
      callback(next, symbols[i - 1]);
    }
  };

  const addAll = (target: Set<string>, source: Set<string>): boolean => {
    const { size } = target;
    source.forEach(terminal => target.add(terminal));
    return target.size > size;
  };

  const repeatUntilStable = (updateFromRule: (rule: GrammarRule) => boolean) => {
    let changed = true;
    while (changed) {
      changed = false;
      for (const rule of rules) {
        if (updateFromRule(rule)) {
          changed = true;
        }
      }
    }
  };

  repeatUntilStable(({ name, symbols }) => {
    if (nullable.has(name) || !symbols.every(s => typeof s === 'string' && nullable.has(s))) {
      return false;
    }
    nullable.add(name);
    return true;
  });

  repeatUntilStable(rule => {
    let beginning = new Set<string>();
    walkBackwards(rule, new Set(), terminals => {
      beginning = terminals;
    });
    return addAll(getSet(first, rule.name), beginning);
  });

  repeatUntilStable(rule => {
    let changed = false;
    walkBackwards(rule, getSet(follow, rule.name), (terminals, symbolBefore) => {
      if (typeof symbolBefore === 'string' && addAll(getSet(follow, symbolBefore), terminals)) {
        changed = true;
      }
    });
    return changed;
  });

  return rules.flatMap(rule => {
    const lookaheads: Set<string>[] = [];
    walkBackwards(rule, getSet(follow, rule.name), terminals => lookaheads.push(terminals));
    return lookaheads.reverse();
  });
};
