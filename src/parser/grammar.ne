@preprocessor typescript
@{%
import LexerAdapter from './LexerAdapter.js';
import { NodeType, AstNode, CommentNode, KeywordNode, IdentifierNode, DataTypeNode } from './ast.js';
import { Token, TokenType } from '../lexer/token.js';

// The lexer here is only to provide the has() method,
// that's used inside the generated grammar definition.
// A proper lexer gets passed to Nearley Parser constructor.
const lexer = new LexerAdapter(chunk => []);

const toKeywordNode = (token: Token): KeywordNode => ({
  type: NodeType.keyword,
  tokenType: token.type,
  text: token.text,
  raw: token.raw,
});

const toDataTypeNode = (token: Token): DataTypeNode => ({
  type: NodeType.data_type,
  text: token.text,
  raw: token.raw,
});

interface CommentAttachments {
  leading?: CommentNode[];
  trailing?: CommentNode[];
}

interface ExpressionList {
  previous?: ExpressionList;
  value: AstNode;
}

const materializeExpressionList = (expressions?: ExpressionList): AstNode[] => {
  const result: AstNode[] = [];
  for (let current = expressions; current; current = current.previous) {
    result.push(current.value);
  }
  result.reverse();
  return result;
};

const addComments = (node: AstNode, { leading, trailing }: CommentAttachments): AstNode => {
  if (leading?.length) {
    node = { ...node, leadingComments: leading };
  }
  if (trailing?.length) {
    node = { ...node, trailingComments: trailing };
  }
  return node;
};

const addCommentsToArray = (nodes: AstNode[], { leading, trailing }: CommentAttachments): AstNode[] => {
  if (leading?.length) {
    const [first, ...rest] = nodes;
    nodes = [addComments(first, { leading }), ...rest];
  }
  if (trailing?.length) {
    const lead = nodes.slice(0, -1);
    const last = nodes[nodes.length-1];
    nodes = [...lead, addComments(last, { trailing })];
  }
  return nodes;
};

// Postprocessors that are shared by several alternatives of a rule

const statement = ([children, delimiter]: any[]) => ({
  type: NodeType.statement,
  children: materializeExpressionList(children),
  hasSemicolon: delimiter.type === TokenType.DELIMITER,
});

const selectClause = ([nameToken, exp, expressions]: any[]) => ({
  type: NodeType.clause,
  nameKw: toKeywordNode(nameToken),
  // Nearley completes every prefix; only materialize the surviving clause's children.
  get children(): AstNode[] {
    return [exp, ...materializeExpressionList(expressions)];
  },
});

const identifier = ([token]: Token[]) => ({
  type: NodeType.identifier,
  quoted: token.type !== TokenType.IDENTIFIER,
  text: token.text,
});

const parameter = ([token]: Token[]) => ({ type: NodeType.parameter, key: token.key, text: token.text });

const literal = ([token]: Token[]) => ({ type: NodeType.literal, text: token.text });

const operator = ([token]: Token[]) => ({ type: NodeType.operator, text: token.text });

const keyword = ([token]: Token[]) => toKeywordNode(token);

const dataType = ([token]: Token[]) => toDataTypeNode(token);

%}
@lexer lexer

# Conventions:
#
# The _ rule matches optional comments.
#
# Similarly any rule name anding with _ (like "foo_") matches optional comments in the end.
#
# Avoid groups like ( foo | bar ) in rules that are tried for every token. Nearley compiles
# each group to an additional rule, which means additional work at every nesting level.
# Instead write a separate postprocessor for each alternative.

main -> statement:* {%
  ([statements]) => {
    const last = statements[statements.length - 1];
    if (last && !last.hasSemicolon) {
      // we have fully parsed the whole file
      // discard the last statement when it's empty
      return last.children.length > 0 ? statements : statements.slice(0, -1);
    } else {
      // parsing still in progress, do nothing
      return statements;
    }
  }
%}

statement ->
    expressions_or_clauses %DELIMITER {% statement %}
  | expressions_or_clauses %EOF {% statement %}

# To avoid ambiguity, plain expressions can only come before clauses
# For performance, keep both in one persistent list until the surrounding rule is complete.
expressions_or_clauses -> expression_list {% id %}
expressions_or_clauses -> expressions_or_clauses clause {%
  ([previous, value]) => ({ previous, value })
%}

# Avoid free_form_sql:*: Nearley implements it with array concatenation, which
# copies every shared prefix and makes long expression lists quadratic.
# Nearley's null matches no input; undefined represents an empty linked list.
expression_list -> null {% () => undefined %}
expression_list -> expression_list free_form_sql {%
  ([previous, value]) => ({ previous, value })
%}

clause ->
    limit_clause {% id %}
  | select_clause {% id %}
  | other_clause {% id %}
  | set_operation {% id %}

limit_clause -> %LIMIT _ expression_chain_ (%COMMA free_form_sql:+):? {%
  ([limitToken, _, exp1, optional]) => {
    if (optional) {
      const [comma, exp2] = optional;
      return {
        type: NodeType.limit_clause,
        limitKw: addComments(toKeywordNode(limitToken), { trailing: _ }),
        offset: exp1,
        count: exp2,
      };
    } else {
      return {
        type: NodeType.limit_clause,
        limitKw: addComments(toKeywordNode(limitToken), { trailing: _ }),
        count: exp1,
      };
    }
  }
%}

select_clause ->
    %RESERVED_SELECT all_columns_asterisk expression_list {% selectClause %}
  | %RESERVED_SELECT asteriskless_free_form_sql expression_list {% selectClause %}
select_clause -> %RESERVED_SELECT {%
  ([nameToken]) => ({
    type: NodeType.clause,
    nameKw: toKeywordNode(nameToken),
    children: [],
  })
%}

all_columns_asterisk -> %ASTERISK {%
  () => ({ type: NodeType.all_columns_asterisk })
%}

other_clause -> %RESERVED_CLAUSE expression_list {%
  ([nameToken, children]) => ({
    type: NodeType.clause,
    nameKw: toKeywordNode(nameToken),
    get children(): AstNode[] {
      return materializeExpressionList(children);
    },
  })
%}

set_operation -> %RESERVED_SET_OPERATION expression_list {%
  ([nameToken, children]) => ({
    type: NodeType.set_operation,
    nameKw: toKeywordNode(nameToken),
    get children(): AstNode[] {
      return materializeExpressionList(children);
    },
  })
%}

expression_chain_ -> expression_with_comments_:+ {% id %}

expression_chain -> expression _expression_with_comments:* {%
  ([expr, chain]) => [expr, ...chain]
%}

andless_expression_chain -> andless_expression _andless_expression_with_comments:* {%
  ([expr, chain]) => [expr, ...chain]
%}

expression_with_comments_ -> expression _ {%
  ([expr, _]) => addComments(expr, { trailing: _ })
%}

_expression_with_comments -> _ expression {%
  ([_, expr]) => addComments(expr, { leading: _ })
%}

_andless_expression_with_comments -> _ andless_expression {%
  ([_, expr]) => addComments(expr, { leading: _ })
%}

free_form_sql ->
    asteriskless_free_form_sql {% id %}
  | asterisk {% id %}

asteriskless_free_form_sql ->
    asteriskless_andless_expression {% id %}
  | logic_operator {% id %}
  | comma {% id %}
  | comment {% id %}
  | other_keyword {% id %}

expression ->
    andless_expression {% id %}
  | logic_operator {% id %}

andless_expression ->
    asteriskless_andless_expression {% id %}
  | asterisk {% id %}

asteriskless_andless_expression ->
    atomic_expression {% id %}
  | between_predicate {% id %}
  | case_expression {% id %}

atomic_expression ->
    array_subscript {% id %}
  | function_call {% id %}
  | property_access {% id %}
  | parenthesis {% id %}
  | curly_braces {% id %}
  | square_brackets {% id %}
  | operator {% id %}
  | identifier {% id %}
  | parameter {% id %}
  | literal {% id %}
  | data_type {% id %}
  | keyword {% id %}

array_subscript -> %ARRAY_IDENTIFIER _ square_brackets {%
  ([arrayToken, _, brackets]) => ({
    type: NodeType.array_subscript,
    array: addComments({ type: NodeType.identifier, quoted: false, text: arrayToken.text}, { trailing: _ }),
    parenthesis: brackets,
  })
%}
array_subscript -> %ARRAY_KEYWORD _ square_brackets {%
  ([arrayToken, _, brackets]) => ({
    type: NodeType.array_subscript,
    array: addComments(toKeywordNode(arrayToken), { trailing: _ }),
    parenthesis: brackets,
  })
%}

function_call -> %RESERVED_FUNCTION_NAME _ parenthesis {%
  ([nameToken, _, parens]) => ({
    type: NodeType.function_call,
    nameKw: addComments(toKeywordNode(nameToken), { trailing: _ }),
    parenthesis: parens,
  })
%}

parenthesis -> "(" expressions_or_clauses ")" {%
  ([open, children, close]) => ({
    type: NodeType.parenthesis,
    children: materializeExpressionList(children),
    openParen: "(",
    closeParen: ")",
  })
%}

curly_braces -> "{" expression_list "}" {%
  ([open, children, close]) => ({
    type: NodeType.parenthesis,
    children: materializeExpressionList(children),
    openParen: "{",
    closeParen: "}",
  })
%}

square_brackets -> "[" expression_list "]" {%
  ([open, children, close]) => ({
    type: NodeType.parenthesis,
    children: materializeExpressionList(children),
    openParen: "[",
    closeParen: "]",
  })
%}

property_access -> atomic_expression _ %PROPERTY_ACCESS_OPERATOR _ (identifier | array_subscript | all_columns_asterisk | parameter) {%
  // Allowing property to be <array_subscript> is currently a hack.
  // A better way would be to allow <property_access> on the left side of array_subscript,
  // but we currently can't do that because of another hack that requires
  // %ARRAY_IDENTIFIER on the left side of <array_subscript>.
  ([object, _1, dot, _2, [property]]) => {
    return {
      type: NodeType.property_access,
      object: addComments(object, { trailing: _1 }),
      operator: dot.text,
      property: addComments(property, { leading: _2 }),
    };
  }
%}

between_predicate -> %BETWEEN _ andless_expression_chain _ %AND _ andless_expression {%
  ([betweenToken, _1, expr1, _2, andToken, _3, expr2]) => ({
    type: NodeType.between_predicate,
    betweenKw: toKeywordNode(betweenToken),
    expr1: addCommentsToArray(expr1, { leading: _1, trailing: _2 }),
    andKw: toKeywordNode(andToken),
    expr2: [addComments(expr2, { leading: _3 })],
  })
%}

case_expression -> %CASE _ expression_chain_:? case_clause:* %END {%
  ([caseToken, _, expr, clauses, endToken]) => ({
    type: NodeType.case_expression,
    caseKw: addComments(toKeywordNode(caseToken), { trailing: _ }),
    endKw: toKeywordNode(endToken),
    expr: expr || [],
    clauses,
  })
%}

case_clause -> %WHEN _ expression_chain_ %THEN _ expression_chain_ {%
  ([whenToken, _1, cond, thenToken, _2, expr]) => ({
    type: NodeType.case_when,
    whenKw: addComments(toKeywordNode(whenToken), { trailing: _1 }),
    thenKw: addComments(toKeywordNode(thenToken), { trailing: _2 }),
    condition: cond,
    result: expr,
  })
%}
case_clause -> %ELSE _ expression_chain_ {%
  ([elseToken, _, expr]) => ({
    type: NodeType.case_else,
    elseKw: addComments(toKeywordNode(elseToken), { trailing: _ }),
    result: expr,
  })
%}

comma -> %COMMA {% () => ({ type: NodeType.comma }) %}

asterisk -> %ASTERISK {% operator %}

operator -> %OPERATOR {% operator %}

identifier ->
    %IDENTIFIER {% identifier %}
  | %QUOTED_IDENTIFIER {% identifier %}
  | %VARIABLE {% identifier %}

parameter ->
    %NAMED_PARAMETER {% parameter %}
  | %QUOTED_PARAMETER {% parameter %}
  | %NUMBERED_PARAMETER {% parameter %}
  | %POSITIONAL_PARAMETER {% parameter %}
  | %CUSTOM_PARAMETER {% parameter %}

literal ->
    %NUMBER {% literal %}
  | %STRING {% literal %}

keyword ->
    %RESERVED_KEYWORD {% keyword %}
  | %RESERVED_KEYWORD_PHRASE {% keyword %}
  | %RESERVED_JOIN {% keyword %}

data_type ->
    %RESERVED_DATA_TYPE {% dataType %}
  | %RESERVED_DATA_TYPE_PHRASE {% dataType %}
data_type -> %RESERVED_PARAMETERIZED_DATA_TYPE _ parenthesis {%
  ([nameToken, _, parens]) => ({
    type: NodeType.parameterized_data_type,
    dataType: addComments(toDataTypeNode(nameToken), { trailing: _ }),
    parenthesis: parens,
  })
%}

logic_operator ->
    %AND {% keyword %}
  | %OR {% keyword %}
  | %XOR {% keyword %}

other_keyword ->
    %WHEN {% keyword %}
  | %THEN {% keyword %}
  | %ELSE {% keyword %}
  | %END {% keyword %}

_ -> comment:* {% ([comments]) => comments %}

comment -> %LINE_COMMENT {%
  ([token]) => ({
    type: NodeType.line_comment,
    text: token.text,
    precedingWhitespace: token.precedingWhitespace,
  })
%}
comment -> %BLOCK_COMMENT {%
  ([token]) => ({
    type: NodeType.block_comment,
    text: token.text,
    precedingWhitespace: token.precedingWhitespace,
  })
%}
comment -> %DISABLE_COMMENT {%
  ([token]) => ({
    type: NodeType.disable_comment,
    text: token.text,
    precedingWhitespace: token.precedingWhitespace,
  })
%}
