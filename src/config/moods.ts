import type { MenuItem } from "@/data/menu";

export const MOOD_OPTIONS = [
  {
    id: "sleepy",
    label: "Sleepy",
    emoji: "😴",
    subtitle: "Coffee, espresso, cold brew & energy boosters",
    activeClass: "bg-amber-600 text-white border-amber-600 shadow-md",
    idleClass: "bg-card text-foreground border-border hover:border-amber-500/60",
  },
  {
    id: "very_hungry",
    label: "Very Hungry",
    emoji: "🍔",
    subtitle: "Filling burgers, pizzas, pasta, momos & mains",
    activeClass: "bg-orange-600 text-white border-orange-600 shadow-md",
    idleClass: "bg-card text-foreground border-border hover:border-orange-500/60",
  },
  {
    id: "something_sweet",
    label: "Something Sweet",
    emoji: "🍰",
    subtitle: "Desserts, bakery treats, shakes & sweet sips",
    activeClass: "bg-rose-600 text-white border-rose-600 shadow-md",
    idleClass: "bg-card text-foreground border-border hover:border-rose-500/60",
  },
] as const;

export type MoodId = (typeof MOOD_OPTIONS)[number]["id"];

export function isMoodId(raw: unknown): raw is MoodId {
  return raw === "sleepy" || raw === "very_hungry" || raw === "something_sweet";
}

/**
 * Default mood tags inferred from category & name when staff haven't customized an item's moods yet.
 */
export function getDefaultMoodsForItem(item: Pick<MenuItem, "category" | "name">): MoodId[] {
  const cat = (item.category || "").toLowerCase();
  const name = (item.name || "").toLowerCase();
  const moods = new Set<MoodId>();

  // Sleepy: coffee, espresso, chai, matcha, cold brew
  if (
    cat.includes("hot beverages") ||
    cat.includes("coffee") ||
    /espresso|cappuccino|latte|coffee|cold brew|macchiato|flat white|chai|matcha|green tea/.test(name)
  ) {
    moods.add("sleepy");
  }

  // Very Hungry: savory food & mains
  if (
    cat.includes("burger") ||
    cat.includes("pizza") ||
    cat.includes("momos") ||
    cat.includes("starter") ||
    cat.includes("mains") ||
    cat.includes("bites") ||
    cat.includes("bowls")
  ) {
    if (!name.includes("dessert") && !name.includes("chocolate momos")) {
      moods.add("very_hungry");
    }
  }

  // Something Sweet: desserts, bakery, milkshakes, sweet drinks
  if (
    cat.includes("dessert") ||
    cat.includes("bakery") ||
    /chocolate|milkshake|smoothie|brownie|cake|tiramisu|waffle|scoop|banoffee|croissant|knot|caramel|oreo|vanilla|dessert|granola|fruit bowl/.test(name)
  ) {
    moods.add("something_sweet");
  }

  return Array.from(moods);
}

/**
 * Returns an item's active mood tags: staff-configured `item.moods` if present, else sensible defaults.
 */
export function getItemMoods(item: Pick<MenuItem, "category" | "name" | "moods">): MoodId[] {
  if (Array.isArray(item.moods)) {
    return item.moods.filter(isMoodId);
  }
  return getDefaultMoodsForItem(item);
}
