import { THEMES, THEME_VALUE_MAP } from "@/config/themes";

const STORAGE_KEY = "theme";
const DEFAULT_THEME = "system";

export function buildThemeInitScript(): string {
  const variantMap: Record<string, "light" | "dark" | "system"> =
    Object.fromEntries(THEMES.map((t) => [t.id, t.variant]));

  const allClasses = Array.from(
    new Set(
      Object.values(THEME_VALUE_MAP).flatMap((c) =>
        c.split(" ").filter(Boolean),
      ),
    ),
  );

  const payload = JSON.stringify({
    storageKey: STORAGE_KEY,
    defaultTheme: DEFAULT_THEME,
    valueMap: THEME_VALUE_MAP,
    variantMap,
    allClasses,
  });

  return `(function(){try{var c=${payload};var r=document.documentElement;var s=null;try{s=localStorage.getItem(c.storageKey)}catch{}var id=s||c.defaultTheme;var resolved=id==="system"?(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):id;var cls=c.valueMap[resolved]||resolved;if(c.allClasses.length)r.classList.remove.apply(r.classList,c.allClasses);if(cls)cls.split(" ").forEach(function(x){if(x)r.classList.add(x)});var v=c.variantMap[resolved]||(resolved==="dark"?"dark":"light");if(v==="dark"||v==="light")r.style.colorScheme=v}catch{}})();`;
}
