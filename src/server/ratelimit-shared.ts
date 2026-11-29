import { createHash } from "node:crypto";
import { rateLimit } from "./ratelimit";
import type { Repo } from "./repo";

/** Rate limits that every server instance agrees on. The counters live in the database (the same idea as keeping them in Redis), so on a serverless host a visitor cannot get a fresh allowance just by landing on another instance.
 *  If the database cannot be reached the request is allowed ("fail open"): keeping checkout available matters more than perfect limiting. */
const slot = (key: string, windowMs: number, now: number) => {
  const win = Math.floor(now / windowMs);
  return { win, id: `${createHash("sha256").update(key).digest("hex").slice(0, 24)}:${win}` };   // hashed: the key may contain an email address
};

/** Counts one request and says whether it is still within the limit. A cheap in-memory check runs first, so an obvious flood never reaches the database. */
export async function sharedRateLimit(repo: Repo, key: string, max: number, windowMs: number, now = Date.now()): Promise<boolean> {
  if (!rateLimit(`l1:${key}`, max, windowMs, now)) return false;
  try {
    const { win, id } = slot(key, windowMs, now);
    return await repo.withLock(`rl:${id}`, async () => {
      const cur = await repo.docGet<{ n: number }>("ratelimit", id), n = (cur?.n ?? 0) + 1;
      await repo.docPut("ratelimit", id, { id, n, exp: (win + 2) * windowMs });
      return n <= max;
    });
  } catch { return true; }
}

/** For limits that should count only accepted requests (like the contact form): is there still room? Reads only. */
export async function sharedRateHasRoom(repo: Repo, key: string, max: number, windowMs: number, now = Date.now()): Promise<boolean> {
  try { return ((await repo.docGet<{ n: number }>("ratelimit", slot(key, windowMs, now).id))?.n ?? 0) < max; } catch { return true; }
}
/** ...and this counts one accepted request. */
export async function sharedRateCount(repo: Repo, key: string, windowMs: number, now = Date.now()): Promise<void> {
  try {
    const { win, id } = slot(key, windowMs, now);
    await repo.withLock(`rl:${id}`, async () => { const cur = await repo.docGet<{ n: number }>("ratelimit", id); await repo.docPut("ratelimit", id, { id, n: (cur?.n ?? 0) + 1, exp: (win + 2) * windowMs }); });
  } catch { /* fail open */ }
}

/** Housekeeping for the daily retention job: counters whose window is long over. */
export async function purgeRateLimits(repo: Repo, now = Date.now()): Promise<number> {
  let n = 0;
  for (const d of await repo.docList<{ id?: string; exp?: number }>("ratelimit")) if (d.id && typeof d.exp === "number" && d.exp < now) { await repo.docDelete("ratelimit", d.id); n++; }
  return n;
}
