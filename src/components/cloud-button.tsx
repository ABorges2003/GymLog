import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";
import { StyleSheet, Text } from "react-native";

import { PressableScale } from "@/components/pressable-scale";
import type { ThemeColors } from "@/theme/colors";
import { useColors, useThemedStyles } from "@/theme/theme";
import { radius, spacing, TOUCH_TARGET, type } from "@/theme/tokens";

type IconName = ComponentProps<typeof Ionicons>["name"];

// Full-width button of the cloud copy screens: primary (filled) or outlined.
export function CloudButton({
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
  });
}
