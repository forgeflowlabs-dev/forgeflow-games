import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import { brand } from "./src/brand";

const v = (n: string) => `rgb(var(--c-${n}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        bg: v("bg"), surface: v("surface"), surface2: v("surface2"), surface3: v("surface3"),
        ink: v("ink"), mut: v("mut"),
        accent: v("accent"), accent2: v("accent2"), accent3: v("accent3"), accent4: v("accent4"),
      },
      fontFamily: {
        display: ['"Bricolage Grotesque Variable"', "system-ui", "sans-serif"],
        body: ['"Inter Variable"', "system-ui", "sans-serif"],
      },
      borderRadius: { "4xl": "2rem" },
      transitionTimingFunction: { out: "cubic-bezier(.2,.8,.2,1)" },
      keyframes: {
        marquee: { to: { transform: "translateX(-50%)" } },
        drift: { to: { transform: "translate(6vw,4vw) scale(1.12)" } },
        float: { "50%": { translate: "0 -12px" } },
        kenburns: { to: { transform: "scale(1.14) translate(-1.5%,-1%)" } },
        shine: { to: { transform: "translateX(260%) skewX(-18deg)" } },
        rise: { from: { opacity: "0", transform: "translateY(14px)" }, to: { opacity: "1", transform: "none" } },
        pop: { "0%": { transform: "scale(.9)", opacity: "0" }, "100%": { transform: "none", opacity: "1" } },
      },
      animation: {
        marquee: "marquee 60s linear infinite",
        drift: "drift 18s ease-in-out infinite alternate",
        float: "float 7s ease-in-out infinite",
        kenburns: "kenburns 14s ease-in-out infinite alternate",
        rise: "rise .6s cubic-bezier(.2,.8,.2,1) both",
        pop: "pop .25s cubic-bezier(.2,.8,.2,1) both",
      },
    },
  },
  plugins: [
    plugin(({ addBase }) => {
      const vars: Record<string, string> = {};
      for (const [k, val] of Object.entries(brand.palette)) vars[`--c-${k}`] = val;
      addBase({ ":root": vars });
    }),
  ],
} satisfies Config;
