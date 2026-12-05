import { slotPath } from '../../../../src/domain/generative-ui/slotPath';

describe('slotPath', () => {
  it('reads nested slot values by path', () => {
    const slots = {
      title: 'Hi',
      columns: [{ heading: 'A' }, { heading: 'B' }],
      bullets: ['x', 'y'],
    };
    expect(slotPath.get(slots, 'title')).toBe('Hi');
    expect(slotPath.get(slots, 'columns[1].heading')).toBe('B');
    expect(slotPath.get(slots, 'bullets[0]')).toBe('x');
    expect(slotPath.get(slots, 'missing.deep')).toBeUndefined();
  });

  it('sets and unsets values without mutating the input', () => {
    const slots = { bullets: ['a', 'b', 'c'], columns: [{ heading: 'A' }] };
    const next = slotPath.set(slots, 'columns[0].body', 'Body');
    expect(next.columns).toEqual([{ heading: 'A', body: 'Body' }]);
    expect(slots.columns).toEqual([{ heading: 'A' }]);
    expect(slotPath.unset(slots, 'bullets[1]').bullets).toEqual(['a', 'c']);
    expect(slotPath.unset({ title: 'x', subtitle: 'y' }, 'subtitle')).toEqual({ title: 'x' });
    expect(slotPath.set({}, 'bullets[2]', 'z').bullets).toEqual(['', '', 'z']);
  });

  it('rejects malformed or oversized paths', () => {
    expect(slotPath.isValid('columns[0].heading')).toBe(true);
    expect(() => slotPath.parse('columns..x')).toThrow(/Invalid slot path/);
    expect(() => slotPath.parse('__proto__[1]x')).toThrow(/Invalid slot path/);
    expect(() => slotPath.parse('bullets[500]')).toThrow(/too large/);
  });
});
