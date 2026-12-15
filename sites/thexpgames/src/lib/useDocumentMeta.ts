import { useEffect } from "react";
import { brand } from "@/brand";

const set = (sel: string, attr: string, val: string) => {
  let el = document.head.querySelector<HTMLMetaElement | HTMLLinkElement>(sel);
  if (!el) {
    el = document.createElement(sel.startsWith("link") ? "link" : "meta");
    const m = /\[(name|property|rel)="([^"]+)"\]/.exec(sel);
    if (m) el.setAttribute(m[1], m[2]);
    document.head.appendChild(el);
  }
  el.setAttribute(attr, val);
};

/** Client-side <title> / description / canonical / og for SPA navigation (postbuild.mjs bakes the same tags into the static HTML). */
export function useDocumentMeta(opts: { title?: string; description?: string; path?: string; image?: string; noindex?: boolean }) {
  const { title, description, path, image, noindex } = opts;
  useEffect(() => {
    const t = title ? `${title} | ${brand.name}` : `${brand.name}: ${brand.tagline}`;
    document.title = t;
    const d = description || brand.description;
    set('meta[name="description"]', "content", d);
    set('meta[property="og:title"]', "content", t);
    set('meta[property="og:description"]', "content", d);
    set('meta[name="twitter:title"]', "content", t);
    set('meta[name="twitter:description"]', "content", d);
    if (path !== undefined) {
      const url = brand.siteUrl + path;
      set('link[rel="canonical"]', "href", url);
      set('meta[property="og:url"]', "content", url);
    }
    if (image) { const u = image.startsWith("http") ? image : brand.siteUrl + image; set('meta[property="og:image"]', "content", u); set('meta[name="twitter:image"]', "content", u); }
    set('meta[name="robots"]', "content", noindex ? "noindex, follow" : "index, follow");
  }, [title, description, path, image, noindex]);
}
