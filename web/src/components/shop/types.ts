import type { Prices } from "@/lib/price";

export interface ShopInfo {
  name: string;
  status: "open" | "paused" | "closed";
  /** Whether the shop's desktop app is connected. Orders are accepted either way. */
  online: boolean;
  queueLength: number;
  /** Set when the shop is closed because its storage is unavailable. */
  message?: string;
  prices: Prices;
}

export interface Item {
  id: string;
  file: File;
  pages: number | null; // null while counting
  thumb: string | null;
  error?: string;
  pageRange: string;
  progress: number; // bytes uploaded
  done: boolean;
}
