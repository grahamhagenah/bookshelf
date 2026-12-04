// Counting attempts per key over a window, to slow down anyone guessing
// passwords or making accounts in bulk. In memory: Stacks runs on one
// machine, and a restart forgetting the counts is fine for this.

export function createLimiter({ max, windowMs }: { max: number; windowMs: number }) {
  const seen = new Map<string, number[]>();
  const recent = (key: string, now: number) => (seen.get(key) ?? []).filter((t) => t > now - windowMs);
  return {
    // Whether this key has already had its share in the window
    blocked(key: string, now = Date.now()) {
      return recent(key, now).length >= max;
    },
    // One more attempt for this key
    hit(key: string, now = Date.now()) {
      const times = recent(key, now);
      times.push(now);
      seen.set(key, times);
      // Forget quiet keys so the map doesn't grow forever
      if (seen.size > 5000) {
        for (const [other] of seen) if (!recent(other, now).length) seen.delete(other);
      }
    },
    // A fresh start, after a sign-in that worked
    clear(key: string) {
      seen.delete(key);
    },
  };
}

const MINUTE = 60 * 1000;

// Wrong passwords: ten for one account, thirty from one address, in a
// quarter of an hour. Plenty for someone who forgot which they used.
export const loginByEmail = createLimiter({ max: 10, windowMs: 15 * MINUTE });
export const loginByIp = createLimiter({ max: 30, windowMs: 15 * MINUTE });
// New accounts from one address: a family signing up together, not a script
export const signupByIp = createLimiter({ max: 5, windowMs: 60 * MINUTE });
// Reset emails asked for from one address; each address is limited too
export const resetByIp = createLimiter({ max: 10, windowMs: 60 * MINUTE });
