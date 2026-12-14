import { useRegistry } from "@/lib/registry";
import { useDocumentMeta } from "@/lib/useDocumentMeta";
import Browse from "@/components/Browse";

export default function Games() {
  const { games } = useRegistry();
  useDocumentMeta({ title: "All games", description: `Browse all ${games.length} free browser games: action, arcade, strategy, RPG and board games. No downloads, no ads.`, path: "/games" });
  return (
    <div className="wrap pb-8 pt-10 sm:pt-14">
      <header className="mb-8 max-w-2xl">
        <p className="eyebrow">The arcade</p>
        <h1 className="mt-3 font-display text-5xl font-extrabold sm:text-6xl">All <span className="text-grad">{games.length}</span> games</h1>
        <p className="mt-3 text-lg text-mut">Free in your browser. Filter by genre, device or multiplayer.</p>
      </header>
      <Browse />
    </div>
  );
}
