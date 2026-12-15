import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';

describe('config', () => {
  it('fills in defaults', () => {
    const config = parseConfig({});
    expect(config.PORT).toBe(3000);
    expect(config.WEB_ORIGIN).toBe('http://localhost:4200');
  });

  it('rejects an invalid port', () => {
    expect(() => parseConfig({ PORT: 'abc' })).toThrow();
  });
});
