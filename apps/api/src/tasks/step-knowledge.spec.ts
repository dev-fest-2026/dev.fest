import { assignCriterionIds, cleanList } from './step-knowledge.js';

const c = (id?: string) => ({ id, type: 'object' as const, condition: ` cond ${id ?? 'new'} `, mandatory: true });

describe('assignCriterionIds', () => {
  it('keeps existing ids and numbers new ones after the highest', () => {
    expect(assignCriterionIds([c('c1'), c(), c('c4'), c()]).map((x) => x.id)).toEqual(['c1', 'c5', 'c4', 'c6']);
  });

  it('renumbers duplicates and trims conditions', () => {
    const out = assignCriterionIds([c('c2'), c('c2')]);
    expect(out.map((x) => x.id)).toEqual(['c2', 'c3']);
    expect(out[0]!.condition).toBe('cond c2');
  });
});

describe('cleanList', () => {
  it('trims, drops empties and case-insensitive duplicates, keeps order', () => {
    expect(cleanList([' Panel A ', '', 'panel a', 'Screw M4', '  '])).toEqual(['Panel A', 'Screw M4']);
  });
});
