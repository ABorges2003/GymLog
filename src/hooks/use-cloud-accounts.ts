import { getRandomBytes } from "expo-crypto";
import { router } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Share } from "react-native";

import {
  changePassword,
  createAccount,
  MIN_PASSWORD_LENGTH,
} from "@/sync/cloud-sync";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// No look-alike characters (0/O, 1/l/I), so it is easy to type from a message.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";

// A random temporary password (12 characters, from expo-crypto).
export function generatePassword(length = 12): string {
  return Array.from(getRandomBytes(length))
    .map((byte) => ALPHABET[byte % ALPHABET.length])
    .join("");
}

// "Mudar palavra-passe" screen: the new password typed twice.
export function useChangePassword() {
  const [saving, setSaving] = useState(false);

  const save = useCallback(async (password: string, repeat: string) => {
    if (password !== repeat) {
      Alert.alert("As palavras-passe não são iguais", "Escreve a mesma duas vezes.");
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      Alert.alert(
        "Palavra-passe curta",
        `Tem de ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
      );
      return;
    }
    setSaving(true);
    try {
      await changePassword(password);
      Alert.alert("Palavra-passe mudada", "Da próxima vez, entra com a nova.");
      router.back();
    } catch (error) {
      Alert.alert("Não foi possível mudar", errorText(error));
    } finally {
      setSaving(false);
    }
  }, []);

  return { saving, save };
}

// "Gerir contas" screen (admins only): creates an account for someone else
// and offers to send them the details.
export function useCreateAccount() {
  const [saving, setSaving] = useState(false);

  const create = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setSaving(true);
      try {
        await createAccount(email, password);
      } catch (error) {
        Alert.alert("Não foi possível criar a conta", errorText(error));
        return false;
      } finally {
        setSaving(false);
      }
      const message =
        `A tua conta do GymLog:\nEmail: ${email.trim()}\nPalavra-passe: ${password}\n\n` +
        "Na app: Definições → Cópia na nuvem → Entrar. Depois muda a palavra-passe em Conta → Mudar palavra-passe.";
      Alert.alert("Conta criada", `${email.trim()} já pode entrar na app.`, [
        { text: "Fechar", style: "cancel" },
        {
          text: "Enviar os dados",
          onPress: () => {
            Share.share({ message }).catch(() => undefined);
          },
        },
      ]);
      return true;
    },
    [],
  );

  return { saving, create };
}
