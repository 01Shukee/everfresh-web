/** Shared by the browser beacon and the server, so the source label saved in the visitor's cookie is exactly the one the dashboard shows. */

/** Only these public pages are named in the traffic report. Order, application and enquiry pages carry private tokens in their address, so they are counted as "other pages" and their address is never stored. */
export const PUBLIC_PATHS = [
  "/", "/order-food", "/vocational-studies", "/vocational-studies/regular", "/vocational-studies/intensive",
  "/event-catering", "/event-catering/quote", "/about", "/contact", "/apply", "/checkout", "/recover", "/vip",
];
export const OTHER_PATH = "/(other pages)";

export function normalisePath(raw: unknown): string {
  if (typeof raw !== "string") return OTHER_PATH;
  let p = raw.split(/[?#]/)[0].trim().toLowerCase();
  if (p.length > 1) p = p.replace(/\/+$/, "");
  return PUBLIC_PATHS.includes(p) ? p : OTHER_PATH;
}

/** Lower-case, safe characters only, short. Used for campaign tags and source labels. */
export function cleanTag(v: unknown, max = 40): string {
  return typeof v === "string" ? v.toLowerCase().replace(/[^a-z0-9 ._:/+-]/g, "").trim().slice(0, max) : "";
}

/** The same source always produces the same key (used in the visitor's source cookie and when crediting orders), e.g. "X (Twitter)" -> "x-twitter". */
export const sourceKey = (label: unknown): string => cleanTag(label, 40).replace(/\s+/g, "-");

const ALIASES: Record<string, string> = {
  ig: "Instagram", instagram: "Instagram", fb: "Facebook", facebook: "Facebook", wa: "WhatsApp", whatsapp: "WhatsApp",
  tiktok: "TikTok", tt: "TikTok", x: "X (Twitter)", twitter: "X (Twitter)", youtube: "YouTube", yt: "YouTube",
  linkedin: "LinkedIn", google: "Google", bing: "Bing", email: "Email", newsletter: "Email", sms: "SMS", flyer: "Flyer", qr: "QR code",
};
const HOSTS: [RegExp, string][] = [
  [/(^|\.)google\./, "Google"], [/(^|\.)bing\.com$/, "Bing"], [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"], [/(^|\.)yahoo\./, "Yahoo"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "Facebook"], [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "X (Twitter)"], [/(^|\.)(linkedin\.com|lnkd\.in)$/, "LinkedIn"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"], [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "WhatsApp"], [/(^|\.)pinterest\./, "Pinterest"], [/(^|\.)reddit\.com$/, "Reddit"],
];
const title = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Where a visit came from. A campaign tag (?utm_source=...) wins over the referring website; no information at all is "Direct". */
export function sourceLabel(i: { referrerHost?: unknown; utmSource?: unknown; utmCampaign?: unknown }): { source: string; campaign: string | null } {
  const us = cleanTag(i.utmSource, 30); const uc = cleanTag(i.utmCampaign, 40) || null;
  if (us) return { source: ALIASES[us] ?? title(us), campaign: uc };
  const host = cleanTag(i.referrerHost, 80).replace(/^www\./, "");
  if (host) { for (const [re, name] of HOSTS) if (re.test(host)) return { source: name, campaign: uc }; return { source: host, campaign: uc }; }
  return { source: "Direct", campaign: uc };
}
