import { Link, useParams } from "react-router-dom";
import { CATEGORY_INTROS } from "@ffg/content/categoryIntros";
import { brand } from "@/brand";
import { useRegistry } from "@/lib/registry";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import { CATEGORIES, genreLabel } from "@/lib/categories";
import Browse from "@/components/Browse";

export default function Category() {
  const { name = "" } = useParams();
  const { games } = useRegistry();
  const list = games.filter((g) => g.genre === name);
  const label = genreLabel(name);
  const color = brand.genreColors[name] || "#8b5cf6";
  const intro = CATEGORY_INTROS[name];
  useDocumentMeta({ title: `${label} games`, description: `Play ${list.length} free ${label.toLowerCase()} games in your browser on ${brand.name}.`, path: `/category/${name}`, noindex: list.length === 0 });

  return (
    <div className="pb-8">
      <header className="relative isolate overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10" style={{ background: `radial-gradient(900px 340px at 15% 0%, ${color}44, transparent 70%), radial-gradient(700px 300px at 90% 20%, rgb(var(--c-accent2) / .25), transparent 70%)` }} />
        <div className="wrap pb-10 pt-12 sm:pt-16">
          <p className="eyebrow" style={{ color }}>Genre</p>
          <h1 className="mt-3 font-display text-5xl font-extrabold sm:text-7xl">{label}</h1>
          <p className="mt-3 text-lg text-mut">{list.length} {list.length === 1 ? "game" : "games"}</p>
          {intro && <div className="mt-5 max-w-3xl space-y-3 text-[16px] leading-relaxed text-ink/85">{intro.text.map((t, i) => <p key={i}>{t.replaceAll("ForgeFlow Games", brand.name)}</p>)}</div>}
          <nav aria-label="Other genres" className="hide-scroll -mx-4 mt-7 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
            {CATEGORIES.filter((c) => games.some((g) => g.genre === c.slug)).map((c) => (
              <Link key={c.slug} to={`/category/${c.slug}`} aria-current={c.slug === name ? "page" : undefined}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm font-bold transition-colors ${c.slug === name ? "border-accent bg-accent text-[#0b0d05]" : "border-white/12 text-mut hover:border-white/30 hover:text-ink"}`}>{c.label}</Link>
            ))}
          </nav>
        </div>
      </header>
      <div className="wrap"><Browse lockedGenre={name} id="cat-browse" /></div>
    </div>
  );
}
