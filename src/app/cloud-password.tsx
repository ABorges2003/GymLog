import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { CloudButton } from "@/components/cloud-button";
import { KeyboardAwareScrollView } from "@/components/keyboard-aware-scroll-view";
import { useChangePassword } from "@/hooks/use-cloud-accounts";
import { MIN_PASSWORD_LENGTH } from "@/sync/cloud-sync";
import type { ThemeColors } from "@/theme/colors";
import { useColors, useThemedStyles } from "@/theme/theme";
import { radius, spacing, type } from "@/theme/tokens";

// Changes the password of the signed-in cloud account.
export default function CloudPasswordScreen() {
  const c = useColors();
  const styles = useThemedStyles(createStyles);
  const { saving, save } = useChangePassword();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");

  return (
    <KeyboardAwareScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.hint}>
          Pelo menos {MIN_PASSWORD_LENGTH} caracteres. Continuas com a sessão
          iniciada neste telemóvel.
        </Text>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Nova palavra-passe"
          placeholderTextColor={c.textFaint}
          autoCapitalize="none"
          autoComplete="new-password"
          secureTextEntry
        />
        <TextInput
          style={styles.input}
          value={repeat}
          onChangeText={setRepeat}
          placeholder="Repetir a nova palavra-passe"
          placeholderTextColor={c.textFaint}
          autoCapitalize="none"
          autoComplete="new-password"
          secureTextEntry
        />
        <CloudButton
          disabled={saving}
          icon="checkmark"
          label={saving ? "A guardar..." : "Guardar"}
          primary
          onPress={() => save(password, repeat)}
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
