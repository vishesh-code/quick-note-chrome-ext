// theme.js — applies light/dark/system theme via a data attribute on <html>.
import { getSettings } from "./storage.js";

export async function applyTheme() {
  const settings = await getSettings();
  const mode = settings.theme || "system";
  const root = document.documentElement;

  function resolve(mode) {
    if (mode === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
    return mode;
  }

  root.setAttribute("data-theme", resolve(mode));

  if (mode === "system") {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", () => {
      root.setAttribute("data-theme", resolve("system"));
    });
  }
}
