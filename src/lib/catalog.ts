import type { Segment } from "./types";
import {
  Archive, Armchair, Bath, Bed, Briefcase, CookingPot, DoorOpen, Lamp, Package, Sofa, Baby, Utensils,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type ProductCategory =
  | "kitchen" | "wardrobe" | "sofa" | "bedroom" | "table_chairs" | "kids"
  | "hallway" | "bathroom" | "office" | "lighting_decor" | "accessories";

export const CATEGORIES: { key: ProductCategory; icon: LucideIcon; tone: string }[] = [
  { key: "kitchen", icon: CookingPot, tone: "bg-brand-50 text-brand-700" },
  { key: "wardrobe", icon: Archive, tone: "bg-wood-50 text-wood-700" },
  { key: "sofa", icon: Sofa, tone: "bg-sky-50 text-sky-800" },
  { key: "bedroom", icon: Bed, tone: "bg-violet-50 text-violet-700" },
  { key: "table_chairs", icon: Utensils, tone: "bg-wood-50 text-wood-700" },
  { key: "kids", icon: Baby, tone: "bg-brand-50 text-brand-700" },
  { key: "hallway", icon: DoorOpen, tone: "bg-sky-50 text-sky-800" },
  { key: "bathroom", icon: Bath, tone: "bg-violet-50 text-violet-700" },
  { key: "office", icon: Briefcase, tone: "bg-brand-50 text-brand-700" },
  { key: "lighting_decor", icon: Lamp, tone: "bg-wood-50 text-wood-700" },
  { key: "accessories", icon: Package, tone: "bg-sky-50 text-sky-800" },
];
export const categoryIcon = (c: string) => CATEGORIES.find((x) => x.key === c)?.icon ?? Armchair;
export const categoryTone = (c: string) => CATEGORIES.find((x) => x.key === c)?.tone ?? "bg-brand-50 text-brand-700";

export interface Product {
  id: string;
  workshop_id: string;
  title: string;
  category: ProductCategory;
  description: string | null;
  price_from: number | null;
  lead_time_days: number | null;
  photos: string[];
  is_active: boolean;
  segment: Segment;
  created_at: string;
}
