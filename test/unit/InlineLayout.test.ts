import InlineLayout, { InlineLayoutError } from '../../src/formatter/InlineLayout.js';
import { WS } from '../../src/formatter/Layout.js';

describe('InlineLayout', () => {
  const testLayout = (expressionWidth: number, ...items: (WS | string)[]): string => {
    const layout = new InlineLayout(expressionWidth);
    layout.add(...items);
    return layout.toString();
  };

  it('accepts items up to the expression width', () => {
    expect(testLayout(7, 'foo', WS.SPACE, 'bar')).toBe('foo bar');
    expect(() => testLayout(6, 'foo', WS.SPACE, 'bar')).toThrow(InlineLayoutError);
  });

  it('includes trailing space to the width', () => {
    expect(testLayout(4, 'foo', WS.SPACE)).toBe('foo ');
    expect(() => testLayout(3, 'foo', WS.SPACE)).toThrow(InlineLayoutError);
  });

  it('checks the width after adding all the items', () => {
    expect(testLayout(3, 'foo', WS.SPACE, WS.NO_SPACE)).toBe('foo');
    expect(testLayout(4, 'foo', WS.SPACE, WS.NO_SPACE, ',')).toBe('foo,');
  });

  it('keeps count of the width over several calls', () => {
    const layout = new InlineLayout(8);
    layout.add('foo', WS.SPACE);
    layout.add(WS.NO_SPACE, ',', WS.SPACE);
    layout.add('bar');
    expect(layout.toString()).toBe('foo, bar');
    expect(() => layout.add(WS.SPACE)).toThrow(InlineLayoutError);
  });

  it('does not accept newlines', () => {
    expect(() => testLayout(50, 'foo', WS.NEWLINE)).toThrow(InlineLayoutError);
    expect(() => testLayout(50, 'foo', WS.MANDATORY_NEWLINE)).toThrow(InlineLayoutError);
  });

  it('separates two dashes', () => {
    expect(testLayout(50, 'a', '-', '-b')).toBe('a- -b');
  });
});
