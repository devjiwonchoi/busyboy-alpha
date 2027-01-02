export type AppearanceChoice = "system" | "light" | "dark";

const STORE = "busyboy-appearance";

export function readAppearance(): AppearanceChoice {
  if (typeof window === "undefined") return "system";
  const stored = window.localStorage.getItem(STORE);
  if (stored === "light" || stored === "dark" || stored === "system") return stored;
  return "system";
}

export function applyAppearance(choice: AppearanceChoice) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (choice === "system") {
    delete root.dataset.theme;
    root.style.colorScheme = "light dark";
  } else {
    root.dataset.theme = choice;
    root.style.colorScheme = choice;
  }
  window.localStorage.setItem(STORE, choice);
}
