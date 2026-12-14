import { fileURLToPath } from "node:url";
import type { Config } from "tailwindcss";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: ["class"],
  content: [here("./index.html"), here("./src/**/*.{ts,tsx}")],
  theme: {
    extend: {
      colors: {
        border: token("border"),
        background: token("background"),
        foreground: token("foreground"),
        card: token("card"),
        destructive: token("destructive"),
        primary: { DEFAULT: token("primary"), foreground: token("primary-foreground") },
        muted: { DEFAULT: token("muted"), foreground: token("muted-foreground") },
      },
    },
  },
} satisfies Config;
