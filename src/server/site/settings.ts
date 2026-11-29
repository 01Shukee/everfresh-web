import { cleanImageUrl, IMAGE_URL_HELP } from "../image-url";
import { randomUUID } from "node:crypto";
import { site } from "../../config/site";
import { normaliseWhatsAppNumber } from "../catering/whatsapp";
import type { Repo } from "../repo";

export interface Img { url: string; alt: string }
export interface SiteSettings {
  business: { name: string; legalName: string; tagline: string; description: string | null; notifyEmail: string | null };
contact: {
  phone: string | null;
  vocationalPhone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  hours: string[];
  whatsapp: string | null;
  vocationalWhatsapp: string | null;
  mapConfirmed: boolean;
  social: { label: string; url: string }[];
};
  about: { intro: string | null; mission: string | null; values: string[]; history: string | null; foodInfo: string | null; vocationalInfo: string | null; cateringInfo: string | null; credentials: string[]; photos: { id: string; url: string; alt: string; caption: string }[] };
  homepage: { benefits: string[]; heroImages: { food: Img | null; studies: Img | null; catering: Img | null }; featured: { id: string; kind: "food" | "project" | "event" | "student"; title: string; caption: string; url: string; alt: string }[] };
  brand: { logoUrl: string | null; logoAlt: string; emblemUrl: string | null; faviconUrl: string | null };
  faqs: { id: string; q: string; a: string; published: boolean; sort: number }[];
}
export const SECTIONS = ["business", "contact", "about", "homepage", "brand", "faqs"] as const;
export type Section = (typeof SECTIONS)[number];
export const defaultSettings = (): SiteSettings => ({
  business: { name: site.name, legalName: site.legalName, tagline: site.tagline, description: null, notifyEmail: null },
contact: {
  phone: site.contact.phone,
  vocationalPhone: site.contact.vocationalPhone,
  email: site.contact.email,
  address: site.contact.address,
  city: site.contact.city,
  hours: site.contact.hours ? [site.contact.hours] : [],
  whatsapp: site.contact.whatsappDigits,
  vocationalWhatsapp: site.contact.vocationalWhatsappDigits,
  mapConfirmed: false,
  social: [],
},
  about: { intro: null, mission: null, values: [], history: null, foodInfo: null, vocationalInfo: null, cateringInfo: null, credentials: [], photos: [] },
  homepage: { benefits: [], heroImages: { food: null, studies: null, catering: null }, featured: [] },
  brand: { logoUrl: null, logoAlt: "Everfresh logo", emblemUrl: null, faviconUrl: null },
  faqs: [],
});
/** Stored sections override the defaults; a section that was never saved keeps its default. */
async function loadSettings(repo: Repo): Promise<SiteSettings> {
  const st = (await repo.docGet<Partial<SiteSettings>>("site", "main")) ?? {};
  const d = defaultSettings();
  const merged = {
    ...d,
    ...Object.fromEntries(SECTIONS.filter((k) => st[k] !== undefined).map((k) => [k, st[k]])),
  } as SiteSettings;

if (st.contact) {
  merged.contact = {
    ...d.contact,
    ...st.contact,

    phone: d.contact.phone,
    vocationalPhone: d.contact.vocationalPhone,
    email: d.contact.email,
    whatsapp: d.contact.whatsapp,
    vocationalWhatsapp: d.contact.vocationalWhatsapp,
  };
}

  return merged;
}
export const whatsappFrom = (s: SiteSettings) => normaliseWhatsAppNumber(s.contact.whatsapp);

type R<T> = { ok: true; value: T } | { ok: false; error: string };
const t = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const lines = (v: unknown, n: number, m: number) => (Array.isArray(v) ? v.map((x) => t(x, m)).filter(Boolean).slice(0, n) : []);
export const imgOk = (v: unknown): string | null => cleanImageUrl(v);
const isRec = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const img = (v: any): R<Img | null> => { if (!v || !isRec(v) || !t(v.url, 400)) return { ok: true, value: null }; const u = imgOk(v.url); if (!u) return { ok: false, error: `That image address cannot be used. ${IMAGE_URL_HELP}` }; if (!t(v.alt, 140)) return { ok: false, error: "Add alt text describing each image." }; return { ok: true, value: { url: u, alt: t(v.alt, 140) } }; };

export function validateSection(section: Section, input: unknown): R<unknown> {
  const raw: any = input;
  if (!isRec(raw) && section !== "faqs") return { ok: false, error: "Invalid content." };
  switch (section) {
    case "business": { const name = t(raw.name, 80), legalName = t(raw.legalName, 120); if (name.length < 2 || legalName.length < 2) return { ok: false, error: "Enter the business name and legal name." }; const ne = t(raw.notifyEmail, 120).toLowerCase() || null; if (ne && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(ne)) return { ok: false, error: "Enter a valid notification email address, or leave it blank." }; return { ok: true, value: { name, legalName, tagline: t(raw.tagline, 80), description: t(raw.description, 800) || null, notifyEmail: ne } }; }
case "contact": {
  const address = t(raw.address, 250) || null;

  if (raw.mapConfirmed === true && !address) {
    return {
      ok: false,
      error: "Enter the address before turning on the map link.",
    };
  }

  const social = (Array.isArray(raw.social) ? raw.social : [])
    .slice(0, 8)
    .map((x: any) => ({
      label: t(x?.label, 40),
      url: t(x?.url, 300),
    }));

  if (
    social.some(
      (x: any) => !x.label || !/^https:\/\/[^\s]+$/.test(x.url)
    )
  ) {
    return {
      ok: false,
      error: "Each social link needs a label and an https:// address.",
    };
  }

  return {
    ok: true,
    value: {
      address,
      city: t(raw.city, 80) || null,
      hours: lines(raw.hours, 14, 80),
      mapConfirmed: raw.mapConfirmed === true,
      social,
    },
  };
}
    case "about": {
      const photos = (Array.isArray(raw.photos) ? raw.photos : []).slice(0, 12).map((p: any) => ({ id: t(p?.id, 40) || randomUUID(), url: imgOk(p?.url) ?? "", alt: t(p?.alt, 140), caption: t(p?.caption, 200) }));
      if (photos.some((p: any) => !p.url || !p.alt)) return { ok: false, error: `Each About photo needs a usable image address and alt text. ${IMAGE_URL_HELP}` };
      return { ok: true, value: { intro: t(raw.intro, 2000) || null, mission: t(raw.mission, 1000) || null, values: lines(raw.values, 12, 160), history: t(raw.history, 4000) || null, foodInfo: t(raw.foodInfo, 1500) || null, vocationalInfo: t(raw.vocationalInfo, 1500) || null, cateringInfo: t(raw.cateringInfo, 1500) || null, credentials: lines(raw.credentials, 10, 200), photos } };
    }
    case "homepage": {
      const hi: any = {}; for (const k of ["food", "studies", "catering"]) { const r = img(raw.heroImages?.[k]); if (!r.ok) return r; hi[k] = r.value; }
      const featured = (Array.isArray(raw.featured) ? raw.featured : []).slice(0, 12).map((f: any) => ({ id: t(f?.id, 40) || randomUUID(), kind: f?.kind, title: t(f?.title, 100), caption: t(f?.caption, 200), url: imgOk(f?.url) ?? "", alt: t(f?.alt, 140) }));
      if (featured.some((f: any) => !["food", "project", "event", "student"].includes(f.kind) || !f.title || !f.url || !f.alt)) return { ok: false, error: `Each featured item needs a type, title, alt text and a usable image address. ${IMAGE_URL_HELP}` };
      return { ok: true, value: { benefits: lines(raw.benefits, 8, 160), heroImages: hi, featured } };
    }
    case "brand": { const o: any = { logoAlt: t(raw.logoAlt, 140) || "Everfresh logo" }; for (const k of ["logoUrl", "emblemUrl", "faviconUrl"]) { const v = t(raw[k], 400); if (v && !imgOk(v)) return { ok: false, error: `That ${k.replace("Url", "")} image address cannot be used. ${IMAGE_URL_HELP}` }; o[k] = v ? imgOk(v) : null; } return { ok: true, value: o }; }
    case "faqs": { const l = (Array.isArray(raw) ? raw : raw?.faqs); if (!Array.isArray(l)) return { ok: false, error: "Invalid FAQs." }; const f = l.slice(0, 30).map((x: any, i: number) => ({ id: t(x?.id, 40) || randomUUID(), q: t(x?.q, 200), a: t(x?.a, 1500), published: x?.published === true, sort: Number.isInteger(x?.sort) ? x.sort : i })); if (f.some((x) => !x.q || !x.a)) return { ok: false, error: "Each FAQ needs a question and an answer." }; return { ok: true, value: f }; }
  }
}
export async function saveSection(repo: Repo, section: Section, raw: unknown): Promise<R<unknown>> {
  const v = validateSection(section, raw); if (!v.ok) return v; const st = (await repo.docGet<Record<string, unknown>>("site", "main")) ?? {}; st[section] = v.value; await repo.docPut("site", "main", st); clearSettingsCache(repo); return v;
}

/** Short-lived memory cache for the site settings. Every page reads them (footer, contact details), so during a rush this saves a database read on every request: cache-aside with a short TTL.
 *  - On in production only (SETTINGS_CACHE_MS overrides it; 0 turns it off). Tests and local development always read fresh.
 *  - Saving a section in the admin clears it straight away on that server; other servers catch up within the TTL.
 *  - Requests arriving at the same moment share ONE database read, so an expired entry cannot cause a stampede. */
const settingsTtl = () => { const v = Number(process.env.SETTINGS_CACHE_MS ?? (process.env.NODE_ENV === "production" ? 20_000 : 0)); return Number.isFinite(v) && v > 0 ? v : 0; };
const settingsCache = new WeakMap<Repo, { at: number; v?: SiteSettings; p?: Promise<SiteSettings> }>();
export function clearSettingsCache(repo: Repo) { settingsCache.delete(repo); }
export async function getSettings(repo: Repo): Promise<SiteSettings> {
  const ttl = settingsTtl(); if (!ttl) return loadSettings(repo);
  const hit = settingsCache.get(repo);
  if (hit?.v && Date.now() - hit.at < ttl) return structuredClone(hit.v);
  if (hit?.p) return structuredClone(await hit.p);
  const p = loadSettings(repo).then((v) => { settingsCache.set(repo, { at: Date.now(), v }); return v; }, (e) => { settingsCache.delete(repo); throw e; });
  settingsCache.set(repo, { at: hit?.at ?? 0, v: hit?.v, p });
  return structuredClone(await p);
}
