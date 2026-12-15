import { API_URL } from './api-url';
import { API_URL as PRODUCTION_API_URL } from './api-url.prod';

describe('API_URL', () => {
  it('points at the local API outside production builds', () => {
    expect(API_URL).toBe('http://localhost:3000');
  });

  it('uses HTTPS with no trailing slash in production', () => {
    expect(PRODUCTION_API_URL).toBe('https://your-api.example.com');
  });
});
