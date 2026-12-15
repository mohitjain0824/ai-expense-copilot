import { formatRupees } from './money';

describe('formatRupees', () => {
  it('groups rupees the Indian way and shows paise only when there are some', () => {
    expect(formatRupees(15_737_400)).toBe('Rs 1,57,374');
    expect(formatRupees(64_950)).toBe('Rs 649.50');
    expect(formatRupees(-250_000)).toBe('-Rs 2,500');
    expect(formatRupees(0)).toBe('Rs 0');
  });
});
