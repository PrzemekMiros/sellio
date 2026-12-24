import { isLocalPreview } from "./auth";
export type SaleCategory = {
  id: string;
  name: string;
  path: string;
  leaf?: boolean;
};
const key = () =>
  "sellnexo.allegro.favorite-categories." +
  (isLocalPreview() ? "demo" : "admin");
export function readFavorites(): SaleCategory[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key()) || "[]");
    return Array.isArray(saved)
      ? saved.filter(
          (c) =>
            /^\d{1,30}$/.test(c?.id) &&
            typeof c.name === "string" &&
            typeof c.path === "string",
        )
      : [];
  } catch {
    return [];
  }
}
export function saveFavorites(categories: SaleCategory[]) {
  localStorage.setItem(key(), JSON.stringify(categories));
}
