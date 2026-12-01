import { MAX_RESENDS_PER_DAY, resendsLeft, startOfSaoPauloDay, type DeliveryStatus } from "@/lib/delivery-rules";
import { supabase } from "@/lib/supabase";
import type { NutriApi } from "./contract";
import type { EbookDto, LibraryDto, OrderStatus, PostDto, StoreSettingsDto } from "./dto";
import { ApiError, NeedsWebError } from "./errors";

/*
 * Adaptador TEMPORÁRIO: lê direto das tabelas do Lovable Cloud com a chave pública + RLS,
 * do mesmo jeito que as server functions do site fazem. Ações que exigem segredos
 * (Mercado Pago, service role, envio de e-mail) lançam NeedsWebError e o app abre o site.
 * Quando a API NestJS existir, troque EXPO_PUBLIC_API_MODE para "nest" e este arquivo pode sair.
 */

type PostRow = {
  id: string; slug: string; title: string; excerpt: string; category: string; image: string;
  read_minutes: number; published_at: string; body: string;
};
type EbookRow = {
  id: string; slug: string; title: string; subtitle: string; category: string; image: string;
  price: number | string; old_price: number | string | null; pages: number; recipes: number | null;
  badge: string | null; description: string; includes: string[]; for_who: string[]; active: boolean; pdf_path: string | null;
};
type SettingsRow = {
  bundle_title: string; bundle_description: string; bundle_price: number | string;
  bundle_active: boolean; support_email: string;
};

const fail = (message: string): never => {
  throw new ApiError(500, message);
};

const toPostDto = (r: PostRow): PostDto => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  excerpt: r.excerpt,
  category: r.category,
  image: r.image,
  readMinutes: r.read_minutes,
  publishedAt: r.published_at,
  body: r.body,
});

const toEbookDto = (r: EbookRow): EbookDto => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  subtitle: r.subtitle,
  category: r.category,
  image: r.image,
  price: Number(r.price),
  oldPrice: r.old_price == null ? null : Number(r.old_price),
  pages: r.pages,
  recipes: r.recipes,
  badge: r.badge,
  description: r.description,
  includes: r.includes ?? [],
  forWho: r.for_who ?? [],
  available: r.active && !!r.pdf_path,
});

const toSettingsDto = (r: SettingsRow, bundleAvailable: boolean): StoreSettingsDto => ({
  bundleTitle: r.bundle_title,
  bundleDescription: r.bundle_description,
  bundlePrice: Number(r.bundle_price),
  bundleActive: r.bundle_active,
  bundleAvailable,
  supportEmail: r.support_email,
});

const POST_COLUMNS = "id, slug, title, excerpt, category, image, read_minutes, published_at, body";

export const supabaseApi: NutriApi = {
  async listPosts() {
    const { data, error } = await supabase
      .from("posts")
      .select(POST_COLUMNS)
      .eq("published", true)
      .order("published_at", { ascending: false });
    if (error) fail(error.message);
    return (data as PostRow[]).map(toPostDto);
  },

  async getPost(slug) {
    const { data, error } = await supabase
      .from("posts")
      .select(POST_COLUMNS)
      .eq("slug", slug)
      .eq("published", true)
      .maybeSingle();
    if (error) fail(error.message);
    return data ? toPostDto(data as PostRow) : null;
  },

  async getCatalog() {
    const [ebooks, settings] = await Promise.all([
      supabase.from("ebooks").select("*").eq("active", true).order("sort_order").order("created_at"),
      supabase.from("store_settings").select("*").eq("id", 1).single(),
    ]);
    if (ebooks.error) fail(ebooks.error.message);
    if (settings.error) fail(settings.error.message);
    const activeEbooks = ebooks.data as EbookRow[];
    const storeSettings = settings.data as SettingsRow;
    const bundleAvailable = storeSettings.bundle_active
      && Number(storeSettings.bundle_price) > 0
      && activeEbooks.length > 0
      && activeEbooks.every((ebook) => !!ebook.pdf_path);
    return {
      ebooks: activeEbooks.map(toEbookDto),
      settings: toSettingsDto(storeSettings, bundleAvailable),
    };
  },

  async getMyLibrary(): Promise<LibraryDto> {
    const { data: auth } = await supabase.auth.getSession();
    const userId = auth.session?.user.id;
    if (!userId) throw new ApiError(401, "Entre na sua conta para ver suas compras.");

    const [purchases, attempts, orders] = await Promise.all([
      supabase
        .from("purchases")
        .select(
          "id, delivery_status, delivery_error, last_sent_at, confirmed_at, created_at, email, ebooks(slug, title, subtitle, image, category)",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("delivery_attempts")
        .select("purchase_id")
        .eq("user_id", userId)
        .eq("kind", "resend")
        .gte("created_at", startOfSaoPauloDay().toISOString()),
      supabase
        .from("orders")
        .select("id, title, amount, status, created_at, environment")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    if (purchases.error) fail(purchases.error.message);

    const counts = new Map<string, number>();
    for (const a of (attempts.data ?? []) as { purchase_id: string }[]) {
      counts.set(a.purchase_id, (counts.get(a.purchase_id) ?? 0) + 1);
    }

    type EbookRef = LibraryDto["items"][number]["ebook"];
    type PurchaseRow = {
      id: string; email: string; delivery_status: string; delivery_error: string | null;
      last_sent_at: string | null; confirmed_at: string | null; created_at: string;
      ebooks: EbookRef | EbookRef[];
    };
    type OrderRow = { id: string; title: string; amount: number | string; status: string; created_at: string; environment: string };

    return {
      items: ((purchases.data ?? []) as unknown as PurchaseRow[]).map((p) => ({
        id: p.id,
        email: p.email,
        status: p.delivery_status as DeliveryStatus,
        error: p.delivery_error,
        lastSentAt: p.last_sent_at,
        confirmedAt: p.confirmed_at,
        purchasedAt: p.created_at,
        ebook: Array.isArray(p.ebooks) ? (p.ebooks[0] ?? null) : p.ebooks,
        resendsLeft: resendsLeft(counts.get(p.id) ?? 0),
      })),
      orders: ((orders.data ?? []) as OrderRow[]).map((o) => ({
        id: o.id,
        title: o.title,
        amount: Number(o.amount),
        status: o.status,
        createdAt: o.created_at,
        environment: o.environment,
      })),
      maxResends: MAX_RESENDS_PER_DAY,
    };
  },

  async startCheckout(input) {
    // Criar a preferência do Mercado Pago exige o token secreto: só o servidor pode fazer.
    throw new NeedsWebError(input.kind === "ebook" ? `/ebooks/${input.slug}` : "/ebooks");
  },

  async syncOrder(orderId) {
    // Só lê o status (o webhook do site atualiza o pedido). RLS: o dono do pedido pode ler.
    const { data } = await supabase.from("orders").select("status, title, kind").eq("id", orderId).maybeSingle();
    if (!data) return { status: "not_found" as OrderStatus };
    return { status: data.status as OrderStatus, title: data.title as string, kind: data.kind as "ebook" | "bundle" };
  },

  async resendDelivery() {
    throw new NeedsWebError("/conta", "O reenvio ainda é feito pelo site. Vamos abrir sua área do cliente.");
  },

  async confirmReceived() {
    throw new NeedsWebError("/conta", "A confirmação ainda é feita pelo site. Vamos abrir sua área do cliente.");
  },
};
