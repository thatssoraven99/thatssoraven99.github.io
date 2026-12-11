// The closet "brain": how items are stored, found, and styled into outfits.
// Nothing in this file knows about MCP. index.ts wires these functions up as tools.

import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ---------- What a clothing item looks like ----------

export const CATEGORIES = ["top", "bottom", "dress", "outerwear", "shoes", "accessory"] as const;
export type Category = (typeof CATEGORIES)[number];

export const SEASONS = ["spring", "summer", "fall", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export const STYLES = ["casual", "work", "dressy", "going-out", "lounge", "active"] as const;
export type Style = (typeof STYLES)[number];

export interface ClosetItem {
  id: string;
  name: string;
  category: Category;
  color: string;
  material?: string;
  pattern?: string;
  seasons: Season[]; // when it's comfortable to wear
  styles: Style[]; // what kinds of events it works for
  location: string; // where it lives, e.g. "Walk-in, Rack 1"
  tags: string[]; // extra search words, e.g. "thigh-high", "cropped"
  photo?: string; // optional link to a photo
  notes?: string;
  addedAt: string;
}

// ---------- Where the data lives ----------

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, "..", "data");
const SAMPLE_PATH = path.join(dataDir, "closet.sample.json");

// Your real closet file. It's git-ignored so it never ends up on your public website.
// Set CLOSET_DATA_PATH to keep it somewhere else (for example, iCloud Drive).
export function dataPath(): string {
  return process.env.CLOSET_DATA_PATH ?? path.join(dataDir, "closet.json");
}

export async function loadCloset(): Promise<ClosetItem[]> {
  const file = dataPath();
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as ClosetItem[];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    // First run: start your closet from the sample items.
    const sample = await fs.readFile(SAMPLE_PATH, "utf8");
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, sample);
    return JSON.parse(sample) as ClosetItem[];
  }
}

async function saveCloset(items: ClosetItem[]): Promise<void> {
  const file = dataPath();
  // Write to a temp file, then swap it in, so a crash can't leave a half-written closet.
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(items, null, 2) + "\n");
  await fs.rename(tmp, file);
}

// ---------- list_items ----------

export interface ListFilters {
  category?: Category;
  color?: string;
  season?: Season;
  location?: string;
}

const has = (haystack: string | undefined, needle: string) =>
  (haystack ?? "").toLowerCase().includes(needle.toLowerCase());

export function filterItems(items: ClosetItem[], f: ListFilters): ClosetItem[] {
  return items.filter(
    (i) =>
      (!f.category || i.category === f.category) &&
      (!f.color || has(i.color, f.color)) &&
      (!f.season || i.seasons.includes(f.season)) &&
      (!f.location || has(i.location, f.location)),
  );
}

// ---------- search_items ----------

// Every word must appear somewhere in the item: "black satin" finds black satin pieces only.
export function searchItems(items: ClosetItem[], query: string): ClosetItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    const text = [i.name, i.category, i.color, i.material, i.pattern, i.location, i.notes, ...i.tags, ...i.styles]
      .join(" ")
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

// ---------- add_item ----------

export type NewItem = Omit<ClosetItem, "id" | "addedAt" | "seasons" | "styles" | "tags"> &
  Partial<Pick<ClosetItem, "seasons" | "styles" | "tags">>;

export async function addItem(input: NewItem): Promise<ClosetItem> {
  const items = await loadCloset();
  const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
  let id = base;
  for (let n = 2; items.some((i) => i.id === id); n++) id = `${base}-${n}`;

  const item: ClosetItem = {
    ...input,
    id,
    seasons: input.seasons?.length ? input.seasons : [...SEASONS],
    styles: input.styles?.length ? input.styles : ["casual"],
    tags: input.tags ?? [],
    addedAt: new Date().toISOString(),
  };
  items.push(item);
  await saveCloset(items);
  return item;
}

// ---------- suggest_outfit ----------

// Words in the occasion that tell us how dressed-up to be.
const OCCASION_WORDS: [Style, string[]][] = [
  ["going-out", ["cocktail", "mixer", "party", "date", "club", "night out", "drinks", "birthday", "concert"]],
  ["dressy", ["wedding", "gala", "formal", "dinner", "church", "banquet", "graduation", "cocktail"]],
  ["work", ["work", "office", "meeting", "tech", "conference", "interview", "school", "teach", "networking", "mixer"]],
  ["active", ["gym", "workout", "run", "hike", "yoga"]],
  ["lounge", ["home", "lounge", "sleep", "chill"]],
];

export function stylesForOccasion(occasion: string): Style[] {
  const text = occasion.toLowerCase();
  const found = OCCASION_WORDS.filter(([, words]) => words.some((w) => text.includes(w))).map(([s]) => s);
  return found.length ? found : ["casual"];
}

export function seasonForTemp(tempF: number): Season {
  if (tempF >= 78) return "summer";
  if (tempF >= 62) return "spring";
  if (tempF >= 45) return "fall";
  return "winter";
}

const NEUTRALS = ["black", "white", "cream", "ivory", "beige", "tan", "camel", "gray", "grey", "charcoal", "brown", "navy", "denim", "nude"];
const isNeutral = (c: string) => NEUTRALS.some((n) => c.toLowerCase().includes(n));

export interface OutfitRequest {
  occasion: string;
  temperatureF?: number;
  excludeIds?: string[]; // pieces you swiped "nope" on
}

export interface OutfitPiece {
  id: string;
  name: string;
  category: Category;
  color: string;
  location: string;
}

export interface OutfitResult {
  occasion: string;
  temperatureF?: number;
  lookingFor: { styles: Style[]; season?: Season; needsOuterwear: boolean };
  outfit: OutfitPiece[];
  grabList: string[]; // "Black satin slip skirt → Walk-in, Rack 1"
  missing: string[]; // what we couldn't find in your closet
  why: string[];
}

export function suggestOutfit(items: ClosetItem[], req: OutfitRequest): OutfitResult {
  const styles = stylesForOccasion(req.occasion);
  const season = req.temperatureF === undefined ? undefined : seasonForTemp(req.temperatureF);
  const needsOuterwear = req.temperatureF !== undefined && req.temperatureF < 60;
  const pool = items.filter((i) => !req.excludeIds?.includes(i.id));

  // Higher score = better fit for this occasion and weather.
  const score = (i: ClosetItem) => {
    let s = 0;
    s += i.styles.filter((st) => styles.includes(st)).length * 3;
    if (season) s += i.seasons.includes(season) ? 2 : -4;
    return s;
  };
  const best = (cat: Category, chosen: ClosetItem[]) => {
    // Keep it to one bold color: if we already picked a non-neutral, prefer neutrals.
    const hasStatement = chosen.some((c) => !isNeutral(c.color));
    const candidates = pool
      .filter((i) => i.category === cat)
      .map((i) => ({ i, s: score(i) - (hasStatement && !isNeutral(i.color) ? 3 : 0) }))
      .filter(({ s }) => s > 0)
      .sort((a, b) => b.s - a.s || a.i.name.localeCompare(b.i.name));
    return candidates[0]?.i;
  };

  const chosen: ClosetItem[] = [];
  const missing: string[] = [];
  const pick = (cat: Category) => {
    const found = best(cat, chosen);
    if (found) chosen.push(found);
    return found;
  };

  // Base: a dress, or a top + bottom — whichever fits the occasion better.
  const dress = best("dress", chosen);
  const top = best("top", chosen);
  const bottom = best("bottom", chosen);
  const separatesScore = top && bottom ? (score(top) + score(bottom)) / 2 : -Infinity;
  if (dress && score(dress) >= separatesScore) {
    chosen.push(dress);
  } else {
    if (!pick("top")) missing.push("a top");
    if (!pick("bottom")) missing.push("a bottom");
  }
  if (!pick("shoes")) missing.push("shoes");
  if (needsOuterwear && !pick("outerwear")) missing.push("a coat or jacket");
  pick("accessory");

  const why = [
    `Occasion "${req.occasion}" reads as: ${styles.join(" + ")}.`,
    season ? `${req.temperatureF}°F feels like ${season}, so pieces tagged for ${season} come first.` : "No temperature given, so weather wasn't considered.",
  ];
  if (needsOuterwear) why.push("Under 60°F, so a layer is included.");
  if (req.excludeIds?.length) why.push(`Skipped ${req.excludeIds.length} piece(s) you passed on.`);

  return {
    occasion: req.occasion,
    temperatureF: req.temperatureF,
    lookingFor: { styles, season, needsOuterwear },
    outfit: chosen.map(({ id, name, category, color, location }) => ({ id, name, category, color, location })),
    grabList: chosen.map((i) => `${i.name} → ${i.location}`),
    missing,
    why,
  };
}
