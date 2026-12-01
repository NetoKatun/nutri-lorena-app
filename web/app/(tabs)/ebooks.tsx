import { router } from "expo-router";
import {
  ArrowRight,
  BadgePercent,
  BookOpen,
  CreditCard,
  Dumbbell,
  Leaf,
  Mail,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Utensils,
  type LucideIcon,
} from "lucide-react-native";
import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { BookCard } from "@/components/site/BookCard";
import { BuyButton } from "@/components/site/BuyButton";
import { EbookCover } from "@/components/site/EbookCover";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { ErrorState, Loading, Message } from "@/components/ui/States";
import { Eyebrow, Heading, T } from "@/components/ui/Typography";
import { useCatalog } from "@/hooks/queries";
import { useGrid } from "@/hooks/useGrid";
import { EBOOK_CATEGORIES, formatPrice } from "@/lib/content";
import type { Ebook } from "@/lib/types";
import { colors, fonts, radius, shadow, withAlpha } from "@/theme/tokens";

type Filter = "Todos" | "Promoção" | (typeof EBOOK_CATEGORIES)[number];

const CATEGORY_ICON: Record<string, LucideIcon> = { Receitas: Utensils, Fitness: Dumbbell, "Bem-estar": Leaf };

const trust: { icon: LucideIcon; label: string }[] = [
  { icon: Mail, label: "PDF no seu e-mail" },
  { icon: BookOpen, label: "Leia onde quiser" },
  { icon: Stethoscope, label: "Feito por nutricionista" },
  { icon: CreditCard, label: "Mercado Pago" },
  { icon: ShieldCheck, label: "Garantia de 7 dias" },
];

/** Depoimentos provisórios (iguais aos do site) até chegarem os reais. */
const reviews = [
  { name: "Mariana S.", role: "Leitora do Receitas Fit", text: "Comecei a planejar as marmitas da semana em uma tarde. As receitas são simples e minha família adorou." },
  { name: "Paula R.", role: "Leitora do guia de treino", text: "Finalmente entendi o que comer antes e depois do treino. Linguagem clara e sem terrorismo nutricional." },
  { name: "Camila T.", role: "Comprou o Kit Completo", text: "Vale muito a pena o kit. Uso os e-books como consulta toda semana, principalmente as listas de compras." },
  { name: "Juliana M.", role: "Leitora do guia de bem-estar", text: "Mudei pequenos hábitos de sono e alimentação e já sinto diferença na disposição durante o dia." },
];

export default function StoreScreen() {
  const catalog = useCatalog();
  const scrollRef = useRef<ScrollView>(null);
  const positions = useRef({ catalogo: 0, kit: 0 });
  const [filter, setFilter] = useState<Filter>("Todos");
  const [query, setQuery] = useState("");
  const [draftQuery, setDraftQuery] = useState("");
  const grid = useGrid({ phone: 2, tablet: 3, wide: 4, gap: 16 });
  const tiles = useGrid({ phone: 2, tablet: 2, wide: 3, gap: 12 });

  const ebooks = catalog.data?.ebooks ?? [];
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ebooks.filter((e) => {
      if (filter === "Promoção" && !e.oldPrice) return false;
      if (filter !== "Todos" && filter !== "Promoção" && e.category !== filter) return false;
      if (!q) return true;
      return [e.title, e.subtitle, e.description, e.category].some((t) => t.toLowerCase().includes(q));
    });
  }, [ebooks, filter, query]);

  if (catalog.isPending) return <Loading />;
  if (catalog.isError) return <ErrorState onRetry={() => catalog.refetch()} />;
  const { settings } = catalog.data;
  if (ebooks.length === 0) return <Message title="Novos e-books em breve" text="Volte em alguns dias para conferir o catálogo." />;

  const scrollTo = (key: keyof typeof positions.current) =>
    scrollRef.current?.scrollTo({ y: Math.max(0, positions.current[key] - 12), animated: true });

  function goToCatalog(next: Filter, q = query) {
    setFilter(next);
    setQuery(q);
    scrollTo("catalogo");
  }

  const onSale = ebooks.filter((e) => e.oldPrice).length;
  const countOf = (c: string) => ebooks.filter((e) => e.category === c).length;
  const reviewWidth = Math.min(grid.width - 56, 380);

  return (
    <Screen ref={scrollRef} padded={false} refreshing={catalog.isRefetching} onRefresh={() => catalog.refetch()}>
      {/* Abertura: título, busca e capas */}
      <View style={styles.px}>
        <View style={{ paddingTop: 24, alignItems: "center" }}>
          <Heading size={36} align="center">
            Descubra e leia <Heading size={36} color={colors.highlight}>{ebooks.length} e-books</Heading> de nutrição
          </Heading>
          <T color={colors.mutedForeground} align="center" leading={1.5} style={{ marginTop: 12, maxWidth: 520 }}>
            Receitas, treino e bem-estar criados por nutricionista para você aplicar hoje mesmo.
          </T>
          <View style={styles.searchBar}>
            <TextInput
              value={draftQuery}
              onChangeText={setDraftQuery}
              onSubmitEditing={() => goToCatalog(filter, draftQuery)}
              placeholder="Busque por receita, treino, hábito…"
              placeholderTextColor={colors.mutedForeground}
              accessibilityLabel="Buscar e-books"
              returnKeyType="search"
              style={styles.searchInput}
            />
            <Button size="icon" accessibilityLabel="Buscar" icon={Search} onPress={() => goToCatalog(filter, draftQuery)} />
          </View>
        </View>
        <FloatingCovers ebooks={ebooks} />
      </View>

      {/* Faixa de confiança */}
      <View style={styles.trust}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 28, paddingHorizontal: 20 }}>
          {trust.map(({ icon: Icon, label }) => (
            <View key={label} style={{ alignItems: "center", gap: 8, width: 96 }}>
              <Icon size={28} strokeWidth={1.5} color={colors.mutedForeground} />
              <T size={10} weight="semibold" color={colors.mutedForeground} align="center" style={{ letterSpacing: 1.6, textTransform: "uppercase" }}>
                {label}
              </T>
            </View>
          ))}
        </ScrollView>
      </View>

      {/* Categorias */}
      <View style={[styles.px, { marginTop: 48 }]}>
        <SectionTitle eyebrow="Categorias" title="Explore por tema" />
        <View style={{ marginTop: 20, flexDirection: "row", flexWrap: "wrap", gap: tiles.gap }}>
          {settings.bundleAvailable && (
            <Pressable onPress={() => scrollTo("kit")} accessibilityRole="button" style={[styles.bundleTile, { width: tiles.itemWidth * 2 + tiles.gap }]}>
              <View style={styles.bundleIcon}>
                <Package size={28} color={colors.primaryForeground} />
              </View>
              <T size={18} weight="bold" color={colors.secondaryForeground}>
                {settings.bundleTitle}
              </T>
              <T size={14} color={withAlpha(colors.secondaryForeground, 0.7)}>
                {ebooks.length} e-books por {formatPrice(settings.bundlePrice)}
              </T>
            </Pressable>
          )}
          {EBOOK_CATEGORIES.map((c) => (
            <CategoryTile key={c} width={tiles.itemWidth} icon={CATEGORY_ICON[c] ?? BookOpen} title={c} count={countOf(c)} onPress={() => goToCatalog(c, "")} />
          ))}
          <CategoryTile width={tiles.itemWidth} icon={BadgePercent} title="Em promoção" count={onSale} onPress={() => goToCatalog("Promoção", "")} />
          {!settings.bundleAvailable && (
            <CategoryTile width={tiles.itemWidth} icon={BookOpen} title="Todos os e-books" count={ebooks.length} onPress={() => goToCatalog("Todos", "")} />
          )}
        </View>
      </View>

      {/* Mais vendidos */}
      <View style={styles.band}>
        <View style={styles.px}>
          <SectionTitle eyebrow="Mais vendidos" title="Qual será sua próxima leitura?" action="Ver catálogo" onAction={() => goToCatalog("Todos", "")} />
        </View>
        <FlatList
          horizontal
          data={ebooks}
          keyExtractor={(e) => e.slug}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 16, paddingTop: 20, paddingBottom: 8 }}
          snapToInterval={grid.itemWidth + 16}
          decelerationRate="fast"
          renderItem={({ item }) => <BookCard ebook={item} style={{ width: grid.itemWidth }} />}
        />
      </View>

      {/* Catálogo completo */}
      <View style={[styles.px, { marginTop: 48 }]} onLayout={(e) => (positions.current.catalogo = e.nativeEvent.layout.y)}>
        <Eyebrow>Catálogo</Eyebrow>
        <Heading size={28} style={{ marginTop: 6 }}>
          {query ? `Resultados para “${query}”` : "Todos os e-books"}
        </Heading>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: 14 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
          {(["Todos", ...EBOOK_CATEGORIES, "Promoção"] as Filter[]).map((f) => (
            <Button key={f} size="sm" rounded variant={f === filter ? "chipActive" : "chip"} onPress={() => setFilter(f)}>
              {f}
            </Button>
          ))}
        </ScrollView>

        {list.length === 0 ? (
          <View style={styles.empty}>
            <T weight="semibold">Nenhum e-book encontrado.</T>
            <Button
              variant="pill"
              style={{ marginTop: 16 }}
              onPress={() => {
                setQuery("");
                setDraftQuery("");
                setFilter("Todos");
              }}
            >
              Limpar busca
            </Button>
          </View>
        ) : (
          <View style={{ marginTop: 20, flexDirection: "row", flexWrap: "wrap", columnGap: grid.gap, rowGap: 36 }}>
            {list.map((e) => (
              <BookCard key={e.slug} ebook={e} style={{ width: grid.itemWidth }} />
            ))}
          </View>
        )}
      </View>

      {/* Depoimentos */}
      <View style={[styles.band, { backgroundColor: colors.muted }]}>
        <View style={[styles.px, { alignItems: "center" }]}>
          <Eyebrow>Leitoras felizes</Eyebrow>
          <Heading size={28} align="center" style={{ marginTop: 6 }}>
            O que dizem sobre os e-books
          </Heading>
        </View>
        <FlatList
          horizontal
          data={reviews}
          keyExtractor={(r) => r.name}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 16, paddingVertical: 24 }}
          snapToInterval={reviewWidth + 16}
          decelerationRate="fast"
          renderItem={({ item: r }) => (
            <View style={[styles.review, { width: reviewWidth }]}>
              <View style={styles.avatar}>
                <T size={18} weight="bold">
                  {r.name.charAt(0)}
                </T>
              </View>
              <View style={{ flex: 1 }}>
                <T size={14} leading={1.6} color={withAlpha(colors.foreground, 0.8)}>
                  “{r.text}”
                </T>
                <T weight="bold" color={colors.highlight} style={{ marginTop: 14 }}>
                  {r.name}
                </T>
                <T size={12} color={colors.mutedForeground}>
                  {r.role}
                </T>
              </View>
            </View>
          )}
        />
      </View>

      {/* Kit completo */}
      {settings.bundleAvailable && (
        <View style={[styles.px, { marginTop: 48 }]} onLayout={(e) => (positions.current.kit = e.nativeEvent.layout.y)}>
          <View style={styles.kit}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Sparkles size={16} color={colors.primary} />
              <T size={12} weight="semibold" color={colors.primary} style={{ letterSpacing: 2.2, textTransform: "uppercase" }}>
                Oferta especial
              </T>
            </View>
            <Heading size={30} color={colors.secondaryForeground} style={{ marginTop: 10 }}>
              {settings.bundleTitle}
            </Heading>
            <T color={withAlpha(colors.secondaryForeground, 0.75)} leading={1.5} style={{ marginTop: 8 }}>
              {settings.bundleDescription}
            </T>
            <View style={{ flexDirection: "row", marginTop: 22 }}>
              {ebooks.slice(0, 6).map((e, i) => (
                <View key={e.slug} style={{ marginLeft: i === 0 ? 0 : -22, borderRadius: 8, borderWidth: 2, borderColor: colors.secondary }}>
                  <EbookCover ebook={e} compact style={{ width: 64 }} />
                </View>
              ))}
            </View>
            <T size={14} color={withAlpha(colors.secondaryForeground, 0.6)} style={{ marginTop: 24, textDecorationLine: "line-through" }}>
              {formatPrice(ebooks.reduce((s, e) => s + e.price, 0))}
            </T>
            <Heading size={36} color={colors.secondaryForeground}>
              {formatPrice(settings.bundlePrice)}
            </Heading>
            <BuyButton kind="bundle" size="xl" style={{ marginTop: 16, alignSelf: "flex-start" }}>
              Quero o kit completo
            </BuyButton>
          </View>
        </View>
      )}
    </Screen>
  );
}

function SectionTitle({ eyebrow, title, action, onAction }: { eyebrow: string; title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 16 }}>
      <View style={{ flex: 1 }}>
        <Eyebrow>{eyebrow}</Eyebrow>
        <Heading size={28} style={{ marginTop: 6 }}>
          {title}
        </Heading>
      </View>
      {action && onAction && (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 4 }}>
          <T size={12} weight="semibold" color={colors.mutedForeground} style={{ letterSpacing: 1.6, textTransform: "uppercase" }}>
            {action}
          </T>
          <ArrowRight size={16} color={colors.mutedForeground} />
        </Pressable>
      )}
    </View>
  );
}

function CategoryTile({ icon: Icon, title, count, onPress, width }: { icon: LucideIcon; title: string; count: number; onPress: () => void; width: number }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.tile, { width }, pressed && { opacity: 0.9 }]}>
      <View style={styles.tileIcon}>
        <Icon size={20} color={colors.highlight} />
      </View>
      <View style={{ flex: 1 }}>
        <T weight="semibold" numberOfLines={1}>
          {title}
        </T>
        <T size={12} color={colors.mutedForeground}>
          {count} {count === 1 ? "e-book" : "e-books"}
        </T>
      </View>
    </Pressable>
  );
}

/** Três capas sobrepostas no centro, como no topo da loja do site. */
function FloatingCovers({ ebooks }: { ebooks: Ebook[] }) {
  const pick = (i: number) => ebooks[i % ebooks.length]!;
  const open = (e: Ebook) => router.push({ pathname: "/ebooks/[slug]", params: { slug: e.slug } });
  return (
    <View style={{ marginTop: 36, height: 250, flexDirection: "row", alignItems: "flex-end", justifyContent: "center" }}>
      <Pressable onPress={() => open(pick(1))} style={{ width: 112, marginRight: -24, marginBottom: 16, transform: [{ rotate: "-6deg" }], zIndex: 0 }}>
        <EbookCover ebook={pick(1)} compact priority />
      </Pressable>
      <Pressable onPress={() => open(pick(0))} style={{ width: 160, zIndex: 10 }}>
        <EbookCover ebook={pick(0)} priority glow />
      </Pressable>
      <Pressable onPress={() => open(pick(2))} style={{ width: 112, marginLeft: -24, marginBottom: 16, transform: [{ rotate: "6deg" }], zIndex: 0 }}>
        <EbookCover ebook={pick(2)} compact priority />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  px: { paddingHorizontal: 20 },
  searchBar: { marginTop: 24, width: "100%", maxWidth: 640, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: radius.full, backgroundColor: colors.card, padding: 6, ...shadow.soft },
  searchInput: { flex: 1, height: 40, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 14, color: colors.foreground },
  trust: { marginTop: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: withAlpha(colors.border, 0.7), backgroundColor: withAlpha(colors.card, 0.6), paddingVertical: 24 },
  bundleTile: { alignItems: "center", justifyContent: "center", gap: 10, borderRadius: radius.xxl, backgroundColor: colors.secondary, padding: 24 },
  bundleIcon: { width: 56, height: 56, borderRadius: radius.xxl, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  tile: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.xxl, backgroundColor: colors.card, padding: 14, ...shadow.soft },
  tileIcon: { width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.muted, alignItems: "center", justifyContent: "center" },
  band: { marginTop: 48, backgroundColor: withAlpha(colors.card, 0.6), paddingVertical: 40 },
  empty: { marginTop: 20, borderRadius: radius.xxxl, backgroundColor: colors.card, padding: 32, alignItems: "center" },
  review: { flexDirection: "row", gap: 14, borderRadius: radius.xxl, backgroundColor: colors.card, padding: 20, ...shadow.soft },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  kit: { borderRadius: radius.huge, backgroundColor: colors.secondary, padding: 28 },
});
