import { router } from "expo-router";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import { AUTHOR, formatPrice } from "@/lib/content";
import type { Ebook } from "@/lib/types";
import { colors } from "@/theme/tokens";
import { T } from "../ui/Typography";
import { BuyButton } from "./BuyButton";
import { EbookCover } from "./EbookCover";

/** Card da loja: capa com selo, preço, título, autora e botão Comprar. */
export function BookCard({ ebook: e, style }: { ebook: Ebook; style?: StyleProp<ViewStyle> }) {
  const open = () => router.push({ pathname: "/ebooks/[slug]", params: { slug: e.slug } });
  return (
    <View style={[{ alignItems: "center" }, style]}>
      <Pressable onPress={open} accessibilityRole="link" accessibilityLabel={e.title} style={{ width: "100%" }}>
        <EbookCover ebook={e} style={{ width: "100%" }} />
        {e.badge && (
          <View style={{ position: "absolute", left: 8, top: 8, backgroundColor: colors.primary, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 }}>
            <T size={10} weight="bold" color={colors.primaryForeground} style={{ textTransform: "uppercase" }}>
              {e.badge}
            </T>
          </View>
        )}
      </Pressable>
      <T size={14} align="center" style={{ marginTop: 14 }}>
        {e.oldPrice ? (
          <T size={14} color={colors.mutedForeground} style={{ textDecorationLine: "line-through" }}>
            {formatPrice(e.oldPrice)}
            {"  "}
          </T>
        ) : null}
        <T size={14} weight="bold" color={colors.highlight}>
          {formatPrice(e.price)}
        </T>
      </T>
      <T weight="bold" align="center" leading={1.3} numberOfLines={2} style={{ marginTop: 4 }} onPress={open}>
        {e.title}
      </T>
      <T size={12} color={colors.mutedForeground} style={{ marginTop: 2 }}>
        por {AUTHOR}
      </T>
      <View style={{ flex: 1 }} />
      <BuyButton kind="ebook" slug={e.slug} variant="pill" size="sm" rounded disabled={!e.available} style={{ marginTop: 12 }}>
        {e.available ? "Comprar" : "Indisponível"}
      </BuyButton>
    </View>
  );
}
