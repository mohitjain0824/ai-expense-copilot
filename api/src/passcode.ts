import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

/** Wrong passcodes one address may send within the window before it is shut out. */
export const MAX_WRONG = 10;
export const WINDOW_MS = 15 * 60 * 1000;

const digest = (value: string) => createHash('sha256').update(value).digest();
// Azure's front end reports the caller as address:port, and the port changes per connection.
const withoutPort = (ip: string) => ip.replace(/^\[(.+)\]:\d+$|^([\d.]+):\d+$/, '$1$2');

export function requirePasscode(passcode: string): RequestHandler {
  const expected = digest(passcode);
  // Held in memory: the pilot runs as one instance, and a restart forgetting it is acceptable.
  const failures = new Map<string, { count: number; until: number }>();

  return (req, res, next) => {
    const ip = withoutPort(req.ip ?? '');
    const now = Date.now();
    let seen = failures.get(ip);
    if (seen && now >= seen.until) {
      failures.delete(ip);
      seen = undefined;
    }
    // Even the right passcode waits, or guessing could simply carry on.
    if (seen && seen.count >= MAX_WRONG) {
      res.set('Retry-After', String(Math.ceil((seen.until - now) / 1000)));
      res.status(429).json({
        error: 'Too many wrong passcodes. Try again in 15 minutes.',
        lockedOut: true,
      });
      return;
    }

    const given = req.get('x-pilot-passcode');
    // An unset passcode locks the API instead of opening it.
    if (passcode && given && timingSafeEqual(digest(given), expected)) {
      failures.delete(ip);
      next();
      return;
    }
    // A request with no passcode at all is not a guess.
    if (given) {
      failures.set(ip, { count: (seen?.count ?? 0) + 1, until: seen?.until ?? now + WINDOW_MS });
    }
    res.status(401).json({ error: 'Unauthorized' });
  };
}
