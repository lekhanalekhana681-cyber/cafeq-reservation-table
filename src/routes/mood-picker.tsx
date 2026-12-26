import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus, ShoppingCart, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getItemMoods, MOOD_OPTIONS, type MoodId } from "@/config/moods";
import type { MenuItem } from "@/data/menu";
import {
  getStoredMenu,
  isCocktailsCategoryHidden,
  subscribeToMenuUpdates,
  syncMenuFromSupabase,
} from "@/lib/menu";
import { getOutOfStockItemIds } from "@/lib/stock";
import { subscribeToKitchenEvents } from "@/lib/kitchen.sync";

export const Route = createFileRoute("/mood-picker")({
  component: MoodPickerPage,
});

const CART_KEY = "cafeq_reserve_cart";
type CartMap = Record<string, { qty: number; fulfillment: "pre_ordered" | "at_table" }>;

function readCart(): CartMap {
  try {
    if (typeof window === "undefined") return {};
    const raw = localStorage.getItem(CART_KEY);
    return raw ? (JSON.parse(raw) as CartMap) : {};
  } catch {
    return {};
  }
}

function writeCart(cart: CartMap) {
  try {
    if (Object.keys(cart).length > 0) {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } else {
      localStorage.removeItem(CART_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function MoodPickerPage() {
  const [selectedMood, setSelectedMood] = useState<MoodId>("sleepy");
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [outOfStockIds, setOutOfStockIds] = useState<string[]>([]);
  const [hideCocktails, setHideCocktails] = useState(false);
  const [cart, setCart] = useState<CartMap>(() => readCart());

  const refreshMenu = () => {
    setMenuItems(getStoredMenu());
    setOutOfStockIds(getOutOfStockItemIds());
    setHideCocktails(isCocktailsCategoryHidden());
    syncMenuFromSupabase()
      .then((latest) => {
        if (latest && latest.length > 0) {
          setMenuItems(latest);
          setOutOfStockIds(getOutOfStockItemIds());
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshMenu();
    const unsubMenu = subscribeToMenuUpdates(refreshMenu);
    const unsubKitchen = subscribeToKitchenEvents((event) => {
      if (event.type === "STOCK_CHANGED") {
        setOutOfStockIds(getOutOfStockItemIds());
        setMenuItems(getStoredMenu());
      }
    });
    return () => {
      unsubMenu();
      unsubKitchen();
    };
  }, []);

  const updateQty = (item: MenuItem, delta: number) => {
    const isSoldOut = item.isAvailable === false || outOfStockIds.includes(item.id);
    if (delta > 0 && isSoldOut) {
      toast.error(`${item.name} is currently sold out.`);
      return;
    }
    setCart((prev) => {
      const current = prev[item.id]?.qty ?? 0;
      const next = current + delta;
      const updated: CartMap = { ...prev };
      if (next <= 0) {
        delete updated[item.id];
      } else {
        updated[item.id] = { qty: next, fulfillment: prev[item.id]?.fulfillment || "pre_ordered" };
      }
      writeCart(updated);
      return updated;
    });
    if (delta > 0 && (cart[item.id]?.qty ?? 0) === 0) {
      toast.success(`Added ${item.name} to cart`);
    }
  };

  const matchingItems = useMemo(() => {
    return menuItems.filter((item) => {
      if (hideCocktails && item.isAlcoholic) return false;
      return getItemMoods(item).includes(selectedMood);
    });
  }, [menuItems, selectedMood, hideCocktails]);

  const totalItemsInCart = Object.values(cart).reduce((sum, v) => sum + (v.qty || 0), 0);
  const currentMood = MOOD_OPTIONS.find((m) => m.id === selectedMood)!;

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 sm:py-14 pb-24">
      <div className="text-center max-w-2xl mx-auto">
        <p className="eyebrow inline-flex items-center gap-1.5 justify-center">
          <Sparkles className="size-3.5 text-accent" aria-hidden="true" /> Personalized Picks
        </p>
        <h1 className="mt-2 text-3xl sm:text-5xl font-display font-bold text-foreground">
          Mood Picker
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Tell us how you&apos;re feeling and we&apos;ll suggest matching dishes and drinks you can add straight to your cart.
        </p>
      </div>

      {/* Mood Buttons */}
      <div className="mt-8 grid gap-3 sm:grid-cols-3" role="tablist" aria-label="Select your mood">
        {MOOD_OPTIONS.map((mood) => {
          const isActive = selectedMood === mood.id;
          return (
            <button
              key={mood.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSelectedMood(mood.id)}
              className={`rounded-2xl border-2 p-4 sm:p-5 text-left transition-all cursor-pointer ${
                isActive ? mood.activeClass : mood.idleClass
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="text-2xl" aria-hidden="true">{mood.emoji}</span>
                <span className="font-display font-bold text-lg sm:text-xl">{mood.label}</span>
              </div>
              <p className={`mt-1.5 text-xs ${isActive ? "text-white/90" : "text-muted-foreground"}`}>
                {mood.subtitle}
              </p>
            </button>
          );
        })}
      </div>

      {/* Results Header */}
      <div className="mt-10 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/70">
        <h2 className="text-xl sm:text-2xl font-display font-bold text-foreground">
          {currentMood.emoji} Matches for &ldquo;{currentMood.label}&rdquo;
        </h2>
        <span className="text-xs font-mono text-muted-foreground">{matchingItems.length} items</span>
      </div>

      {/* Matching Menu Cards */}
      {matchingItems.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          No menu items are tagged for &ldquo;{currentMood.label}&rdquo; yet.
        </div>
      ) : (
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {matchingItems.map((item) => {
            const isSoldOut = item.isAvailable === false || outOfStockIds.includes(item.id);
            const qty = cart[item.id]?.qty ?? 0;

            return (
              <article
                key={item.id}
                className={`group flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm transition-all ${
                  isSoldOut ? "opacity-65 grayscale-[40%]" : "hover:shadow-md hover:border-accent/50"
                }`}
              >
                <div className="relative h-44 w-full overflow-hidden bg-muted">
                  <img
                    src={item.image || "/uploads/menu/placeholder.webp"}
                    alt={item.name}
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.src = "/uploads/menu/placeholder.webp";
                    }}
                    className={`h-full w-full object-cover ${isSoldOut ? "grayscale brightness-75" : "group-hover:scale-105 transition-transform duration-500"}`}
                  />

                  <div className="absolute top-3 left-3 flex items-center gap-1.5">
                    <div
                      className={`size-5 rounded bg-background/90 border flex items-center justify-center ${
                        item.isVeg ? "border-emerald-600" : "border-rose-600"
                      }`}
                      title={item.isVeg ? "Vegetarian" : "Non-Vegetarian"}
                    >
                      <span className={`size-2.5 rounded-full ${item.isVeg ? "bg-emerald-600" : "bg-rose-600"}`} />
                    </div>
                    {isSoldOut && (
                      <Badge variant="destructive" className="text-[10px] font-bold uppercase">
                        Sold Out
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className={`font-semibold text-base ${isSoldOut ? "line-through text-muted-foreground" : "text-foreground"}`}>
                        {item.name}
                      </h3>
                      <span className="shrink-0 font-bold text-accent text-base">₹{item.price}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{item.description}</p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-border/50">
                    {isSoldOut ? (
                      <Button disabled size="sm" variant="outline" className="w-full text-xs cursor-not-allowed">
                        Unavailable (Sold Out)
                      </Button>
                    ) : qty > 0 ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-600 inline-flex items-center gap-1">
                          <Check className="size-3.5" /> In Cart
                        </span>
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-secondary/50 p-1">
                          <Button type="button" size="icon" variant="ghost" className="size-7" onClick={() => updateQty(item, -1)} aria-label={`Remove one ${item.name}`}>
                            <Minus className="size-3.5" />
                          </Button>
                          <span className="w-6 text-center text-xs font-bold">{qty}</span>
                          <Button type="button" size="icon" variant="ghost" className="size-7" onClick={() => updateQty(item, 1)} aria-label={`Add one more ${item.name}`}>
                            <Plus className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button type="button" size="sm" className="w-full text-xs font-semibold" onClick={() => updateQty(item, 1)}>
                        <ShoppingCart className="size-3.5 mr-1.5" />
                        Add to Cart
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Bottom Sticky Cart Shortcut */}
      {totalItemsInCart > 0 && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-auto z-40">
          <Button asChild size="lg" className="w-full sm:w-auto shadow-xl font-semibold">
            <Link to="/reserve">
              <ShoppingCart className="size-4 mr-2" />
              View Cart ({totalItemsInCart} {totalItemsInCart === 1 ? "item" : "items"}) & Checkout →
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}
