import { describe, expect, it, vi } from 'vitest';
import { formulaRange } from './actionPreview';

describe('action preview', () => {
  it('computes independent dice bounds without rolling', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      expect(formulaRange('DC(10, 1d20 + @int_mod)',{int_mod:4},{})).toEqual([5,24]);
      expect(formulaRange('1d20 * 100', {}, {})).toEqual([100,2000]);
      expect(formulaRange('1d20 - 1d6', {}, {})).toEqual([-5,19]);
      expect(formulaRange('2d20kh1 * -5', {}, {})).toEqual([-100,-5]);
      expect(formulaRange('(1d4 - 3) * (1d6 - 2)', {}, {})).toEqual([-8,4]);
      expect(random).not.toHaveBeenCalled();
    } finally { random.mockRestore(); }
  });
  it('uses effective stats and applies the roll modifier once, only to dice', () => {
    const stats = { cha_mod:12, int_mod:4 };
    expect(formulaRange('30 + 2 * @cha_mod', stats, {}, -2)).toEqual([54,54]);
    expect(formulaRange('1d20 + max(@int_mod, @cha_mod)', stats, {}, -2)).toEqual([11,30]);
    expect(formulaRange('rounddown(@@local_damage / 2)', {}, {local_damage:51})).toEqual([25,25]);
    expect(formulaRange('dc(10, 1d20 + 1)', {}, {}, -1)).toEqual([1,20]);
  });
  it('never substitutes zero for missing input or evaluates arbitrary functions', () => {
    for (const f of ['100 * @@input + 1', '1d20 / (1d4 - 2)', 'foo()', '1d1','1d20 + @missing']) {
      expect(formulaRange(f, {}, {})).toBeNull();
    }
  });
});
