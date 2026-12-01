import { ScrollView, Text, View } from "react-native";
import { colors, radius } from "@/theme/tokens";

export default function PrivacyPolicy() {
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, backgroundColor: colors.background }}>
      <View style={{ maxWidth: 760, width: "100%", alignSelf: "center", gap: 16, backgroundColor: colors.card, borderRadius: radius.lg, padding: 24 }}>
        <Text style={{ color: colors.foreground, fontSize: 26, fontWeight: "800" }}>Política de Privacidade</Text>
        <Text style={{ color: colors.mutedForeground, lineHeight: 22 }}>
          Este aplicativo coleta nome, e-mail e dados necessários para autenticação, compras, entrega de e-books e suporte.
          Os dados podem ser enviados aos provedores de pagamento e e-mail usados para concluir o serviço.
        </Text>
        <Text style={{ color: colors.mutedForeground, lineHeight: 22 }}>
          Os dados são usados para identificar a conta, processar pedidos, enviar PDFs adquiridos e cumprir obrigações legais.
          Senhas não são armazenadas em texto simples. A cliente pode solicitar exportação ou exclusão da conta pelo aplicativo.
        </Text>
        <Text style={{ color: colors.mutedForeground, lineHeight: 22 }}>
          Contato: suporte@nutrilorenamendes.com.br
        </Text>
      </View>
    </ScrollView>
  );
}
