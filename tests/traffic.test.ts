process.env.REQUIRE_2FA_ROLES = "";
import assert from "node:assert/strict";
import { test } from "node:test";
import { normalisePath, sourceKey, sourceLabel } from "../src/lib/traffic-source";
import { MemoryRepo } from "../src/server/repo";
import { resetRateLimits } from "../src/server/ratelimit";
import { purgeRateLimits, sharedRateLimit } from "../src/server/ratelimit-shared";
import { clearSettingsCache, getSettings, saveSection } from "../src/server/site/settings";
import { resetRateLimit, submitContact } from "../src/server/site/contact";
import { allowAnalyticsWrite, analyticsDropped, purgeTraffic, queueHealth, recordConversion, recordHit, resetAnalyticsShed, trafficSummary } from "../src/server/traffic";

const NOW = Date.parse("2026-11-30T10:00:00Z");                 // 11:00 in Nigeria
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36";

test("traffic: only public pages are named, private links are never kept", () => {
  assert.equal(normalisePath("/order-food"), "/order-food"); assert.equal(normalisePath("/about/?x=1#y"), "/about"); assert.equal(normalisePath("/"), "/");
  for (const p of ["/order/EF-1/secrettoken", "/application/VA-1/tok/form", "/apply/VA-1/tok", "/event-catering/enquiry/CE-1/tok", "/admin", "/nope", 42, null]) assert.equal(normalisePath(p), "/(other pages)", String(p));
});

test("traffic: where a visit came from", () => {
  assert.deepEqual(sourceLabel({ utmSource: "ig", utmCampaign: "Opening Week" }), { source: "Instagram", campaign: "opening week" });
  assert.equal(sourceLabel({ referrerHost: "l.facebook.com" }).source, "Facebook"); assert.equal(sourceLabel({ referrerHost: "www.google.com.ng" }).source, "Google");
  assert.equal(sourceLabel({ referrerHost: "t.co" }).source, "X (Twitter)"); assert.equal(sourceLabel({ referrerHost: "blog.example.org" }).source, "blog.example.org");
  assert.equal(sourceLabel({ referrerHost: "google.com", utmSource: "flyer" }).source, "Flyer");     // a campaign tag wins over the referrer
  assert.equal(sourceLabel({}).source, "Direct"); assert.equal(sourceKey("X (Twitter)"), "x-twitter");
});

test("traffic: counts views, daily visitors, sessions, devices and hours; keeps nothing personal; ignores robots", async () => {
  const repo = new MemoryRepo(); const hit = (o: object) => recordHit(repo, { path: "/", entry: false, ip: "203.0.113.9", ua: IPHONE, now: NOW, ...o });
  assert.equal(await hit({ ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }), false); assert.equal(await hit({ ua: "" }), false);
  await hit({ entry: true, utmSource: "instagram", utmCampaign: "opening", country: "ng" });
  await hit({ path: "/order-food" });                                                                    // same visitor, second page
  await hit({ ip: "198.51.100.7", ua: WINDOWS, path: "/order/EF-1/secrettoken", entry: true, referrerHost: "www.google.com", country: "GH" });
  const s = await trafficSummary(repo, 7, NOW);
  assert.equal(s.totals.views, 3); assert.equal(s.totals.visitors, 2); assert.equal(s.totals.sessions, 2);
  assert.deepEqual(s.sources.map((x) => x.name).sort(), ["Google", "Instagram"]); assert.equal(s.campaigns[0].name, "Instagram / opening");
  assert.equal(s.devices.find((x) => x.name === "mobile")!.count, 2); assert.equal(s.devices.find((x) => x.name === "desktop")!.count, 1);
  assert.equal(s.hours[11], 3); assert.equal(s.daily.at(-1)!.day, "2026-11-30"); assert.equal(s.daily.length, 7);
  assert.deepEqual(s.countries.map((x) => x.name).sort(), ["GH", "NG"]); assert.ok(s.pages.some((x) => x.name === "/(other pages)" && x.count === 1));
  const everything = JSON.stringify(await repo.docList("traffic"));
  for (const secret of ["203.0.113.9", "198.51.100.7", "iPhone", "Chrome", "secrettoken", "EF-1"]) assert.ok(!everything.includes(secret), secret);
});

test("traffic: an order or enquiry is credited once to the source that brought the visitor", async () => {
  const repo = new MemoryRepo();
  await recordHit(repo, { path: "/", entry: true, utmSource: "twitter", ip: "1.1.1.1", ua: WINDOWS, now: NOW });
  assert.equal(await recordConversion(repo, "order", "EF-100", "x-twitter", NOW), true); assert.equal(await recordConversion(repo, "order", "EF-100", "x-twitter", NOW), false);   // a retry is not counted twice
  assert.equal(await recordConversion(repo, "enquiry", "CE-1", undefined, NOW), true);
  const s = await trafficSummary(repo, 30, NOW); assert.equal(s.totals.orders, 1); assert.equal(s.totals.enquiries, 1);
  const tw = s.bySource.find((r) => r.name === "X (Twitter)")!; assert.equal(tw.sessions, 1); assert.equal(tw.orders, 1);
  assert.equal(s.bySource.find((r) => r.name === "Unknown")!.enquiries, 1);
});

test("traffic: analytics is shed first under load, and recovers", () => {
  resetAnalyticsShed(); const t0 = 1_000_000;
  for (let i = 0; i < 60; i++) assert.equal(allowAnalyticsWrite(t0), true, String(i));
  assert.equal(allowAnalyticsWrite(t0), false); assert.equal(analyticsDropped(), 1);
  assert.equal(allowAnalyticsWrite(t0 + 2000), true); resetAnalyticsShed();
});

test("shared rate limit: every server sees the same count, windows reset, keys are independent", async () => {
  const repo = new MemoryRepo(); const W = 600_000, ask = async (key: string, now: number) => { resetRateLimits(); return sharedRateLimit(repo, key, 3, W, now); };   // resetRateLimits() = "a different server with an empty memory"
  assert.deepEqual([await ask("checkout:1.2.3.4", NOW), await ask("checkout:1.2.3.4", NOW), await ask("checkout:1.2.3.4", NOW), await ask("checkout:1.2.3.4", NOW)], [true, true, true, false]);
  assert.equal(await ask("checkout:9.9.9.9", NOW), true); assert.equal(await ask("checkout:1.2.3.4", NOW + W), true);
  assert.ok(!JSON.stringify(await repo.docList("ratelimit")).includes("1.2.3.4"));                            // keys are hashed
  assert.equal(await purgeRateLimits(repo, NOW + 10 * W), 3); assert.equal((await repo.docList("ratelimit")).length, 0);
});

test("contact form: the hourly limit is shared across servers and counts only accepted messages", async () => {
  const repo = new MemoryRepo(); let k = 0; const msg = (o: object = {}) => ({ idempotencyKey: `cm-${String(++k).padStart(4, "0")}-abcdefghijkl`, name: "Test Person", phone: "08031234567", message: "Hello, I would like to know more.", ...o });
  for (let i = 0; i < 5; i++) assert.equal(((await submitContact(repo, msg(), "7.7.7.7", new Date(NOW))) as any).status, 201);
  resetRateLimit(); resetRateLimits();                                                                          // a different server
  assert.equal(((await submitContact(repo, msg(), "7.7.7.7", new Date(NOW))) as any).status, 429);
  assert.equal(((await submitContact(repo, msg({ name: "" }), "8.8.8.8", new Date(NOW))) as any).status, 422);     // a rejected form does not use up the allowance
  assert.equal(((await submitContact(repo, msg(), "8.8.8.8", new Date(NOW))) as any).status, 201);
});

test("site settings cache: one read for a burst, instant refresh after an admin save, off by default", async () => {
  const repo = new MemoryRepo(); const saved = process.env.SETTINGS_CACHE_MS; let reads = 0; const orig = repo.docGet.bind(repo);
  (repo as any).docGet = async (c: string, id: string) => { if (c === "site") reads++; await new Promise((r) => setTimeout(r, 5)); return orig(c, id); };
  try {
    delete process.env.SETTINGS_CACHE_MS; await getSettings(repo); await getSettings(repo); assert.equal(reads, 2);                 // not in production: always fresh
    reads = 0; process.env.SETTINGS_CACHE_MS = "60000"; clearSettingsCache(repo);
    await Promise.all([getSettings(repo), getSettings(repo), getSettings(repo)]); assert.equal(reads, 1);                // a burst shares one read
    await getSettings(repo); assert.equal(reads, 1);
    const a = await getSettings(repo); a.contact.address = "changed by a caller"; assert.notEqual((await getSettings(repo)).contact.address, "changed by a caller");   // callers get copies
    assert.ok((await saveSection(repo, "contact", { address: "New address", mapConfirmed: false })).ok); assert.equal((await getSettings(repo)).contact.address, "New address");
  } finally { if (saved === undefined) delete process.env.SETTINGS_CACHE_MS; else process.env.SETTINGS_CACHE_MS = saved; }
});

test("health and clean-up: email queue is reported, old traffic and counters are purged", async () => {
  const repo = new MemoryRepo(); const mk = (id: string, status: string, attempts: number, minsAgo: number) => repo.docPut("outbox", id, { id, status, attempts, createdAt: new Date(NOW - minsAgo * 60_000).toISOString() });
  await mk("a", "queued", 0, 30); await mk("b", "queued", 1, 5); await mk("c", "failed", 8, 900); await mk("d", "sent", 1, 60);
  const h = await queueHealth(repo, NOW); assert.equal(h.emailWaiting, 2); assert.equal(h.emailFailed, 1); assert.equal(h.oldestWaitingMinutes, 30);
  await recordHit(repo, { path: "/", entry: true, ip: "1.1.1.1", ua: WINDOWS, now: NOW - 500 * 86_400_000 }); await recordHit(repo, { path: "/", entry: true, ip: "1.1.1.1", ua: WINDOWS, now: NOW });
  assert.equal(await purgeTraffic(repo, NOW), 1); assert.equal((await trafficSummary(repo, 365, NOW)).totals.views, 1);
});
