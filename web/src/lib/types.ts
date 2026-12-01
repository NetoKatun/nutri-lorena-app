import type { PostBlock } from "./post-body";

/** Post pronto para a tela (corpo convertido em blocos, data formatada). */
export type Post = {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  image: string;
  readMinutes: number;
  date: string;
  body: PostBlock[];
};

export type Ebook = {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  image: string;
  price: number;
  oldPrice: number | null;
  pages: number;
  recipes: number | null;
  badge: string | null;
  description: string;
  includes: string[];
  forWho: string[];
  available: boolean;
};

export type StoreSettings = {
  bundleTitle: string;
  bundleDescription: string;
  bundlePrice: number;
  bundleActive: boolean;
  bundleAvailable: boolean;
  supportEmail: string;
};

export type Catalog = { ebooks: Ebook[]; settings: StoreSettings };
