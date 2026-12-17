import Ionicons from "@expo/vector-icons/Ionicons";
import { useState, type ComponentProps } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from "react-native";

import { KeyboardAwareScrollView } from "@/components/keyboard-aware-scroll-view";
import { PressableScale } from "@/components/pressable-scale";
import { useCloudSync } from "@/hooks/use-cloud-sync";
import { formatClockTime, formatShortDate } from "@/lib/dates";
import type { ThemeColors } from "@/theme/colors";
import { useColors, useThemedStyles } from "@/theme/theme";
import { radius, spacing, TOUCH_TARGET, type } from "@/theme/tokens";

type IconName = ComponentProps<typeof Ionicons>["name"];

// Copy of the app's data in the cloud (Supabase): sign in once, then changes
// are sent by themselves when there is internet.
export default function CloudScreen() {
  const c = useColors();
  const styles = useThemedStyles(createStyles);
  const cloud = useCloudSync();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const busy = cloud.status.syncing;

  if (!cloud.configured) {
    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Cópia na nuvem</Text>
          <Text style={styles.hint}>
            Esta versão da app não tem a cópia na nuvem configurada. A app
            funciona normalmente com os dados do telemóvel.
          </Text>
        </View>
      </View>
    );
  }

  if (!cloud.loaded) {
    return (
      <View style={styles.container}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <KeyboardAwareScrollView contentContainerStyle={styles.container}>
      {cloud.link === "off" && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Entrar</Text>
          <Text style={styles.hint}>
            Entra uma vez com a tua conta. Depois, as alterações são enviadas
            sozinhas para a nuvem quando há internet. Sem internet, a app
            funciona na mesma e envia mais tarde.
          </Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor={c.textFaint}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
          />
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Palavra-passe"
            placeholderTextColor={c.textFaint}
            autoCapitalize="none"
            autoComplete="password"
            secureTextEntry
            textContentType="password"
          />
          <CloudButton
            disabled={busy}
            icon="log-in-outline"
            label={busy ? "A entrar..." : "Entrar"}
            primary
            onPress={() => {
              cloud.login(email, password).then(() => setPassword(""));
            }}
          />
        </View>
      )}

      {cloud.link === "choose" && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>A nuvem já tem dados</Text>
          <Text style={styles.hint}>
            Este telemóvel ainda não está ligado à cópia na nuvem. Num
            telemóvel novo ou depois de reinstalar, escolhe Restaurar. Até
            escolheres, nada é enviado.
          </Text>
          <CloudButton
            disabled={busy}
            icon="cloud-download-outline"
            label="Restaurar da nuvem"
            primary
            onPress={cloud.restore}
          />
          <CloudButton
            disabled={busy}
            icon="cloud-upload-outline"
            label="Substituir a nuvem por este telemóvel"
            onPress={cloud.replaceCloud}
          />
          <CloudButton
            disabled={busy}
            icon="log-out-outline"
            label="Terminar sessão"
            onPress={cloud.logout}
          />
        </View>
      )}

      {cloud.link === "linked" && (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Cópia na nuvem</Text>
            <Text style={styles.row}>Conta: {cloud.user?.email}</Text>
            <Text style={styles.row}>
              Último envio:{" "}
              {cloud.lastSyncAt
                ? `${formatShortDate(cloud.lastSyncAt)}, ${formatClockTime(cloud.lastSyncAt)}`
                : "ainda não"}
            </Text>
            <Text style={styles.row}>
              {cloud.pending === 0
                ? "Tudo enviado."
                : `Alterações por enviar: ${cloud.pending}`}
            </Text>
            {busy && <ActivityIndicator />}
            {cloud.status.lastError && !busy && (
              <Text style={styles.error}>
                O último envio falhou ({cloud.status.lastError}). As
                alterações ficam guardadas e são enviadas mais tarde.
              </Text>
            )}
            <CloudButton
            disabled={busy}
              icon="cloud-upload-outline"
              label="Enviar agora"
              primary
              onPress={cloud.sendNow}
            />
            <CloudButton
            disabled={busy}
              icon="git-compare-outline"
              label="Comparar registos"
              onPress={cloud.compare}
            />
          </View>

          {cloud.comparison && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Registos</Text>
              <View style={styles.tableRow}>
                <Text style={[styles.tableName, styles.tableHead]}>Tabela</Text>
                <Text style={[styles.tableNumber, styles.tableHead]}>
                  Telemóvel
                </Text>
                <Text style={[styles.tableNumber, styles.tableHead]}>
                  Nuvem
                </Text>
              </View>
              {cloud.comparison.map((row) => (
                <View key={row.table} style={styles.tableRow}>
                  <Text style={styles.tableName}>{row.table}</Text>
                  <Text style={styles.tableNumber}>{row.phone}</Text>
                  <Text
                    style={[
                      styles.tableNumber,
                      row.cloud !== row.phone && styles.error,
                    ]}
                  >
                    {row.cloud}
                  </Text>
                </View>
              ))}
              <Text style={styles.hint}>
                {cloud.comparison.every((row) => row.cloud === row.phone)
                  ? "Os números são iguais nos dois lados."
                  : "Há diferenças (a vermelho). Se houver alterações por enviar, envia primeiro e compara outra vez."}
              </Text>
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Restaurar</Text>
            <Text style={styles.hint}>
              Substitui os dados deste telemóvel pelos da nuvem (por exemplo,
              num telemóvel novo). Pede sempre confirmação antes.
            </Text>
            <CloudButton
            disabled={busy}
              icon="cloud-download-outline"
              label="Restaurar da nuvem"
              onPress={cloud.restore}
            />
            <CloudButton
            disabled={busy}
              icon="log-out-outline"
              label="Terminar sessão"
              onPress={cloud.logout}
            />
          </View>
        </>
      )}
    </KeyboardAwareScrollView>
  );
}

function CloudButton({
  icon,
  label,
  onPress,
  disabled,
  primary = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled: boolean;
  primary?: boolean;
}) {
  const c = useColors();
  const styles = useThemedStyles(createStyles);
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.button,
        primary ? styles.primaryButton : styles.secondaryButton,
        disabled && styles.disabled,
      ]}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={22} color={primary ? c.onPrimary : c.text} />
      <Text style={[styles.buttonText, primary && styles.primaryText]}>
        {label}
      </Text>
    </PressableScale>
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
    row: {
      ...type.body,
      color: c.text,
    },
    error: {
      ...type.subhead,
      color: c.danger,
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
    button: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm,
      minHeight: TOUCH_TARGET + 4,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
    },
    primaryButton: {
      backgroundColor: c.primary,
    },
    secondaryButton: {
      borderWidth: 1,
      borderColor: c.border,
    },
    buttonText: {
      ...type.bodyStrong,
      fontSize: 17,
      color: c.text,
    },
    primaryText: {
      color: c.onPrimary,
    },
    disabled: {
      opacity: 0.6,
    },
    tableRow: {
      flexDirection: "row",
      gap: spacing.sm,
    },
    tableHead: {
      fontWeight: "600",
    },
    tableName: {
      ...type.caption,
      flex: 1,
      color: c.text,
    },
    tableNumber: {
      ...type.caption,
      width: 72,
      textAlign: "right",
      color: c.text,
    },
  });
}
