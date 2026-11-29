"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { normalisePath, sourceKey, sourceLabel } from "@/lib/traffic-source";

/** Counts a page view without tracking anyone personally. It sends only the page name, where the visit came from, and any ?utm_ campaign tags.
 *  Private order and application links are reduced to "other pages" here in the browser, so their addresses never leave the visitor's device.
 *  It does nothing in the admin, or for browsers that ask not to be tracked. */
export function TrafficBeacon() {
  const path = usePathname();
  useEffect(() => {
    try {
      if (!path || path.startsWith("/admin")) return;
      const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
      if (nav.doNotTrack === "1" || nav.globalPrivacyControl || nav.webdriver) return;
      let entry = false;
      try { if (!sessionStorage.getItem("ef_t")) { sessionStorage.setItem("ef_t", "1"); entry = true; } } catch { /* storage blocked: count it as an ordinary view */ }
      const body: Record<string, unknown> = { p: normalisePath(path), e: entry };
      if (entry) {
        let rh = ""; try { const r = document.referrer ? new URL(document.referrer) : null; if (r && r.host !== location.host) rh = r.hostname; } catch { /* ignore */ }
        const q = new URLSearchParams(location.search); body.r = rh; body.us = q.get("utm_source") ?? ""; body.uc = q.get("utm_campaign") ?? "";
        // Remember the source so an order or enquiry can be credited to it. A returning "Direct" visit never erases an earlier campaign.
        const label = sourceLabel({ referrerHost: rh, utmSource: body.us }).source, had = /(?:^|;\s*)ef_src=/.test(document.cookie);
        if (!had || label !== "Direct") document.cookie = `ef_src=${encodeURIComponent(sourceKey(label))}; path=/; max-age=2592000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
      }
      const data = JSON.stringify(body);
      if (!(navigator.sendBeacon && navigator.sendBeacon("/api/t", new Blob([data], { type: "text/plain" })))) fetch("/api/t", { method: "POST", body: data, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => {});
    } catch { /* tracking must never break the page */ }
  }, [path]);
  return null;
}
