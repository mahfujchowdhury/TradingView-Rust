/*
 * Macro Maps' own settings: the map projection, its borders and legend, the
 * country list, and the favorite indicator tabs. The app theme is the app's,
 * not a setting here.
 */
import { createSignal } from "solid-js";
import * as kv from "../kv";
import { DEFAULT_FAVORITES, INDICATOR_BY_ID } from "./indicators";

export type MacroProjection = "natural" | "equal" | "flat";
export type MacroMapsSettings = {
  projection: MacroProjection;
  borders: boolean;
  legend: boolean;
  extras: boolean;
  favorites: string[];
};

const KEY = "ot:macro-maps:settings";
const DEFAULTS: MacroMapsSettings = {
  projection: "natural",
  borders: true,
  legend: true,
  extras: false,
  favorites: [...DEFAULT_FAVORITES],
};

function read(): MacroMapsSettings {
  try {
    const raw = JSON.parse(kv.getItem(KEY) ?? "null") as Partial<MacroMapsSettings> | null;
    if (!raw) return { ...DEFAULTS };
    const projection = raw.projection === "equal" || raw.projection === "flat" ? raw.projection : "natural";
    const favorites = Array.isArray(raw.favorites) ? raw.favorites.filter((id): id is string => typeof id === "string" && INDICATOR_BY_ID.has(id)) : [];
    return {
      projection,
      borders: raw.borders !== false,
      legend: raw.legend !== false,
      extras: raw.extras === true,
      favorites: favorites.length ? favorites : [...DEFAULT_FAVORITES],
    };
  } catch {
    return { ...DEFAULTS };
  }
}

const [settings, setSettings] = createSignal<MacroMapsSettings>(read());
export { settings };

function write(next: MacroMapsSettings): void {
  setSettings(next);
  kv.setItem(KEY, JSON.stringify(next));
}

export function updateSettings(patch: Partial<MacroMapsSettings>): void {
  write({ ...settings(), ...patch });
}

export function toggleFavorite(id: string): void {
  const favorites = settings().favorites;
  const next = favorites.includes(id) ? favorites.filter((x) => x !== id) : [...favorites, id];
  if (!next.length) return;
  write({ ...settings(), favorites: next });
}

export function resetFavorites(): void {
  write({ ...settings(), favorites: [...DEFAULT_FAVORITES] });
}

export function isFavorite(id: string): boolean {
  return settings().favorites.includes(id);
}
