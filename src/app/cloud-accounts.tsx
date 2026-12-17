import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { CloudButton } from "@/components/cloud-button";
import { KeyboardAwareScrollView } from "@/components/keyboard-aware-scroll-view";
import {
  generatePassword,
  useCreateAccount,
} from "@/hooks/use-cloud-accounts";
import type { ThemeColors } from "@/theme/colors";
import { useColors, useThemedStyles } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

// Admins only: creates a cloud account for a friend, who then signs in on
// their phone (Definições → Cópia na nuvem). Each account only ever sees its
// own data.
export default function CloudAccountsScreen() {
  const c = useColors();
  const styles = useThemedStyles(createStyles);
  const { saving, create } = useCreateAccount();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(() => generatePassword());

  return (
    <KeyboardAwareScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Criar conta</Text>
        <Text style={styles.hint}>
          Para um amigo usar a cópia na nuvem. Escreve o email dele; a
          palavra-passe provisória já vem preenchida (podes trocá-la). No fim,
          envia-lhe os dados. Ele só vê os dados dele, e tu vês os de todos no
          painel do Supabase: avisa-o disso.
        </Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="Email do amigo"
          placeholderTextColor={c.textFaint}
          autoCapitalize="none"
          autoComplete="off"
          keyboardType="email-address"
        />
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Palavra-passe provisória"
          placeholderTextColor={c.textFaint}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
        />
        <CloudButton
          disabled={saving}
          icon="refresh"
          label="Gerar outra palavra-passe"
          onPress={() => setPassword(generatePassword())}
        />
        <CloudButton
          disabled={saving}
          icon="person-add-outline"
          label={saving ? "A criar..." : "Criar conta"}
          primary
          onPress={() => {
            create(email, password).then((created) => {
              if (created) {
                setEmail("");
                setPassword(generatePassword());
              }
            });
          }}
        />
      </View>
    </KeyboardAwareScrollView>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      gap: spacing.lg,
      padding: spacing.lg,
    },
    card: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radius.md,
      backgroundColor: c.card,
    },
    cardTitle: {
      ...type.title,
      color: c.text,
    },
    hint: {
      ...type.subhead,
      lineHeight: 21,
      color: c.textMuted,
    },
    input: {
      minHeight: 52,
      paddingHorizontal: 14,
      fontSize: 17,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.input,
      color: c.text,
    },
  });
}
