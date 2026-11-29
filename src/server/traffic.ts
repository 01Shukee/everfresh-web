import { createHash } from "node:crypto";
import { normalisePath, sourceKey, sourceLabel } from "../lib/traffic-source";
import type { OutboxItem } from "./email";
import type { Repo } from "./repo";
import { UniqueViolation } from "./repo";

/** First-party, privacy-friendly traffic counting.
 *  - No cookies that identify anyone, no IP address and no browser string is stored. A visitor is a one-way hash that changes every day.
 *  - Only counts are saved: page views, visitors, where visits came from, devices, countries, busy hours, and which sources led to orders, applications and enquiries.
 *  - Analytics is the first thing dropped when the server is busy (see allowAnalyticsWrite), so a spike never slows down checkout. */

const TRAFFIC = "traffic", CONV = "trafficconv", SHARDS = 8, MAX_VISITORS_PER_SHARD = 5000;
const WAT = 3600_000;                                   // Nigeria time is UTC+1, all year
export const dayOf = (now: number) => new Date(now + WAT).toISOString().slice(0, 10);
const hourOf = (now: number) => new Date(now + WAT).getUTCHours();

export interface TrafficDay {
  day: string; shard: string; views: number; sessions: number; visitors: string[];
  pages: Record<string, number>; sources: Record<string, number>; campaigns: Record<string, number>;
  devices: Record<string, number>; countries: Record<string, number>; hours: number[];
  conversions: Record<string, number>; convBySource: Record<string, number>;
}
const blank = (day: string, shard: string): TrafficDay => ({ day, shard, views: 0, sessions: 0, visitors: [], pages: {}, sources: {}, campaigns: {}, devices: {}, countries: {}, hours: Array(24).fill(0), conversions: {}, convBySource: {} });
const bump = (o: Record<string, number>, k: string, by = 1) => { o[k] = (o[k] ?? 0) + by; };

export const isBot = (ua: string) => !ua || /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|pingdom|uptime|monitor|curl\/|wget|python|go-http|java\/|axios|node-fetch/i.test(ua);
export const deviceOf = (ua: string) => (/ipad|tablet|android(?!.*mobile)/i.test(ua) ? "tablet" : /mobi|iphone|android/i.test(ua) ? "mobile" : "desktop");

/** Token bucket that sheds analytics under load: about 30 records a second per server, short bursts of 60. Beyond that the visit is simply not counted. */
let tokens = 60, last = Date.now(), dropped = 0;
export function allowAnalyticsWrite(now = Date.now()): boolean {
  tokens = Math.min(60, tokens + (Math.max(0, now - last) / 1000) * 30); last = now;   // a clock that steps backwards never removes tokens
  if (tokens >= 1) { tokens -= 1; return true; }
  dropped++; return false;
}
export const analyticsDropped = () => dropped;
export const resetAnalyticsShed = () => { tokens = 60; last = Date.now(); dropped = 0; };

const salt = () => process.env.TRAFFIC_SALT ?? process.env.ADMIN_SESSION_SECRET ?? "everfresh";
const visitorOf = (day: string, ip: string, ua: string) => createHash("sha256").update(`${salt()}|${day}|${ip}|${ua}`).digest("hex").slice(0, 12);

export interface Hit { path: unknown; referrerHost?: unknown; utmSource?: unknown; utmCampaign?: unknown; entry: boolean; ip: string; ua: string; country?: string; now?: number }

/** Counts one page view. Returns false when the visit was ignored (a bot). */
export async function recordHit(repo: Repo, h: Hit): Promise<boolean> {
  if (isBot(h.ua)) return false;
  const now = h.now ?? Date.now(), day = dayOf(now), v = visitorOf(day, h.ip, h.ua), shard = String(parseInt(v.slice(0, 2), 16) % SHARDS);
  const id = `${day}:${shard}`, path = normalisePath(h.path);
  await repo.withLock(`traffic:${id}`, async () => {
    const d = { ...blank(day, shard), ...((await repo.docGet<TrafficDay>(TRAFFIC, id)) ?? {}) };
    d.views++; d.hours[hourOf(now)]++; bump(d.pages, path); bump(d.devices, deviceOf(h.ua));
    if (!d.visitors.includes(v) && d.visitors.length < MAX_VISITORS_PER_SHARD) d.visitors.push(v);
    if (h.entry) {
      const { source, campaign } = sourceLabel(h); d.sessions++; bump(d.sources, source); if (campaign) bump(d.campaigns, `${source} / ${campaign}`);
      const cc = (h.country ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2); bump(d.countries, cc.length === 2 && cc !== "XX" ? cc : "??");
    }
    await repo.docPut(TRAFFIC, id, d);
  });
  return true;
}

/** Counts an order, application, enquiry or message once, and credits it to the source the visitor arrived from.
 *  `ref` is the record's own reference, so a retried request is never counted twice. */
export async function recordConversion(repo: Repo, kind: "order" | "application" | "enquiry" | "message", ref: string, sourceCookie: string | undefined, now = Date.now()): Promise<boolean> {
  try { await repo.docCreate(CONV, `${kind}:${ref}`.slice(0, 80), { id: `${kind}:${ref}`.slice(0, 80), at: new Date(now).toISOString() }); }
  catch (e) { if (e instanceof UniqueViolation) return false; throw e; }
  const day = dayOf(now), id = `${day}:c`, source = sourceKey(sourceCookie) || "unknown";
  await repo.withLock(`traffic:${id}`, async () => {
    const d = { ...blank(day, "c"), ...((await repo.docGet<TrafficDay>(TRAFFIC, id)) ?? {}) };
    bump(d.conversions, kind); bump(d.convBySource, `${kind}|${source}`);
    await repo.docPut(TRAFFIC, id, d);
  });
  return true;
}

const top = (o: Record<string, number>, n = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
const merge = (into: Record<string, number>, from: Record<string, number> | undefined) => { for (const [k, n] of Object.entries(from ?? {})) bump(into, k, n); };

export async function trafficSummary(repo: Repo, days = 30, now = Date.now()) {
  days = Math.min(Math.max(Math.floor(days) || 30, 1), 365);
  const from = dayOf(now - (days - 1) * 86_400_000), all = (await repo.docList<TrafficDay>(TRAFFIC)).filter((d) => d.day >= from);
  const perDay = new Map<string, { day: string; views: number; visitors: number; sessions: number }>();
  for (let i = days - 1; i >= 0; i--) { const day = dayOf(now - i * 86_400_000); perDay.set(day, { day, views: 0, visitors: 0, sessions: 0 }); }
  const pages: Record<string, number> = {}, sources: Record<string, number> = {}, campaigns: Record<string, number> = {}, devices: Record<string, number> = {}, countries: Record<string, number> = {}, conv: Record<string, number> = {}, convBySource: Record<string, number> = {};
  const hours: number[] = Array(24).fill(0);
  for (const d of all) {
    const r = perDay.get(d.day); if (r) { r.views += d.views ?? 0; r.sessions += d.sessions ?? 0; r.visitors += d.visitors?.length ?? 0; }
    merge(pages, d.pages); merge(sources, d.sources); merge(campaigns, d.campaigns); merge(devices, d.devices); merge(countries, d.countries); merge(conv, d.conversions); merge(convBySource, d.convBySource);
    (d.hours ?? []).forEach((n, i) => { hours[i] += n ?? 0; });
  }
  const daily = [...perDay.values()];
  const names = new Map<string, string>();
  for (const n of Object.keys(sources)) names.set(sourceKey(n), n);
  for (const k of Object.keys(convBySource)) { const sk = k.split("|")[1]; if (!names.has(sk)) names.set(sk, sk === "unknown" ? "Unknown" : sk); }
  const bySource = [...names].map(([sk, name]) => ({
    name, sessions: sources[name] ?? 0, orders: convBySource[`order|${sk}`] ?? 0, applications: convBySource[`application|${sk}`] ?? 0,
    enquiries: convBySource[`enquiry|${sk}`] ?? 0, messages: convBySource[`message|${sk}`] ?? 0,
  })).sort((a, b) => b.sessions - a.sessions || b.orders + b.applications + b.enquiries + b.messages - (a.orders + a.applications + a.enquiries + a.messages));
  return {
    days, from, daily,
    totals: { views: daily.reduce((s, r) => s + r.views, 0), visitors: daily.reduce((s, r) => s + r.visitors, 0), sessions: daily.reduce((s, r) => s + r.sessions, 0), orders: conv.order ?? 0, applications: conv.application ?? 0, enquiries: conv.enquiry ?? 0, messages: conv.message ?? 0 },
    pages: top(pages), sources: top(sources), campaigns: top(campaigns), devices: top(devices), countries: top(countries), hours, bySource,
  };
}

/** The "watch the queue length" check: emails waiting to go out, and any that gave up after repeated tries (the dead-letter pile). */
export async function queueHealth(repo: Repo, now = Date.now()) {
  const q = await repo.docList<OutboxItem>("outbox");
  const waiting = q.filter((x) => x.status === "queued"), failed = q.filter((x) => x.status === "failed" && x.attempts >= 8);
  const oldest = waiting.reduce((m, x) => Math.min(m, Date.parse(x.createdAt) || now), now);
  return { emailWaiting: waiting.length, emailFailed: failed.length, emailNotConfigured: q.filter((x) => x.status === "not_configured").length, oldestWaitingMinutes: waiting.length ? Math.round((now - oldest) / 60_000) : 0, analyticsDropped: analyticsDropped() };
}

/** Daily clean-up for the retention job: traffic counts and conversion markers older than about 14 months. */
export async function purgeTraffic(repo: Repo, now = Date.now(), keepDays = 400): Promise<number> {
  const cut = dayOf(now - keepDays * 86_400_000), cutIso = new Date(now - keepDays * 86_400_000).toISOString(); let n = 0;
  for (const d of await repo.docList<TrafficDay>(TRAFFIC)) if (d.day < cut) { await repo.docDelete(TRAFFIC, `${d.day}:${d.shard}`); n++; }
  for (const c of await repo.docList<{ id?: string; at?: string }>(CONV)) if (c.id && c.at && c.at < cutIso) { await repo.docDelete(CONV, c.id); n++; }
  return n;
}
