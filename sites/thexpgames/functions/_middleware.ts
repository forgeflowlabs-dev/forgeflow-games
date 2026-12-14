// Edge rules that a static host cannot express: www -> apex (301), http -> https (301), and keep the *.pages.dev mirror out of search.
// Cloudflare Pages Functions middleware; runs before the static asset lookup.
export const onRequest: PagesFunction = async ({ request, next }) => {
  const url = new URL(request.url);
  const host = url.hostname;
  if (host.startsWith("www.") && host.endsWith("thexpgames.com")) {
    url.hostname = host.slice(4);
    url.protocol = "https:";
    return Response.redirect(url.toString(), 301);
  }
  if (url.protocol === "http:" && host.endsWith("thexpgames.com")) {
    url.protocol = "https:";
    return Response.redirect(url.toString(), 301);
  }
  const res = await next();
  if (host.endsWith(".pages.dev")) {
    const r = new Response(res.body, res);
    r.headers.set("X-Robots-Tag", "noindex, nofollow");
    return r;
  }
  return res;
};
