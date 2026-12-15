import { IconPad } from "./Icons";

// Tokens that are physical keys / buttons. Everything else in a segment is read as the action label.
const KEY = /^(?:[A-Z0-9]|F\d{1,2}|Space(?:bar)?|Shift|Ctrl|Alt|Tab|Esc|Enter|Return|Backspace|Del|Caps|Up|Down|Left|Right|WASD|ZQSD|LMB|RMB|MMB|Mouse|Wheel|Scroll|[←→↑↓⇧⌃⌥↵])$/i;
type Tok = { t: string; key: boolean };

const isKey = (p: string) => KEY.test(p) && (/^[0-9]$/.test(p) || /[←→↑↓⇧⌃⌥↵]/.test(p) || /^[A-Z]/.test(p));

function tokenise(seg: string): Tok[] {
  // split on whitespace but keep "/" and "+" as separators; key-looking tokens become keycaps, the rest is the action label
  const parts = seg.split(/(\s+|\/|\+)/).filter((p) => p && !/^\s+$/.test(p));
  return parts.map((p) => ({ t: p, key: p !== "/" && p !== "+" && isKey(p) }));
}

/** Registry controls strings look like "Move ← → · Fire Space / ↑ / Z · P pause". Each " · " segment becomes one row with keycaps. */
export function ControlsList({ text }: { text: string }) {
  const segs = text.split(/\s+[·•|]\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  if (!segs.length) return null;
  return (
    <ul className="space-y-2.5" aria-label="Keyboard and mouse controls">
      {segs.map((s, i) => (
        <li key={i} className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-[14px] text-ink/90">
          {tokenise(s).map((tk, j) => tk.key
            ? <kbd key={j} className="kbd">{tk.t}</kbd>
            : <span key={j} className={tk.t === "/" || tk.t === "+" ? "text-mut" : ""}>{tk.t}</span>)}
        </li>
      ))}
    </ul>
  );
}

export function GamepadNote({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div className="mt-4 flex items-start gap-3 rounded-2xl bg-white/5 p-3.5 text-sm text-ink/90">
      <IconPad className="mt-0.5 h-5 w-5 shrink-0 text-accent4" />
      <p>{text}</p>
    </div>
  );
}
