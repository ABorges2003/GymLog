import { useFocusEffect } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "react-native";

import { getPendingCount, getSyncState } from "@/db/repositories/sync";
import { isCloudConfigured } from "@/sync/client";
import {
  compareWithCloud,
  countDownloaded,
  downloadCloudCopy,
  getCloudUser,
  getLinkState,
  isAdmin,
  getSyncStatus,
  linkIfCloudEmpty,
  replaceCloudWithPhone,
  restorePhone,
  signIn,
  signOut,
  subscribeSyncStatus,
  syncNow,
  type CloudUser,
  type LinkState,
  type SyncStatus,
} from "@/sync/cloud-sync";
import { totalRows, type CountComparison } from "@/sync/sync";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function confirm(
  title: string,
  text: string,
  action: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      text,
      [
        { text: "Cancelar", style: "cancel", onPress: () => resolve(false) },
        { text: action, style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

// State and actions of the cloud copy screen. Every action that changes the
// phone or deletes in the cloud asks first.
export function useCloudSync() {
  const db = useSQLiteContext();
  const configured = isCloudConfigured();
  const [user, setUser] = useState<CloudUser | null>(null);
  const [link, setLink] = useState<LinkState>("off");
  const [pending, setPending] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [status, setStatus] = useState<SyncStatus>(getSyncStatus());
  const [comparison, setComparison] = useState<CountComparison | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [admin, setAdmin] = useState(false);

  const refresh = useCallback(async () => {
    const [nextUser, nextLink, nextPending, nextLast] = await Promise.all([
      getCloudUser(),
      getLinkState(db),
      getPendingCount(db),
      getSyncState(db, "last_sync_at"),
    ]);
    setUser(nextUser);
    setLink(nextLink);
    setPending(nextPending);
    setLastSyncAt(nextLast);
    setLoaded(true);
    // Only shows the "Gerir contas" button; fails quietly without internet.
    setAdmin(nextUser ? await isAdmin().catch(() => false) : false);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => setLoaded(true));
    }, [refresh]),
  );

  useEffect(
    () =>
      subscribeSyncStatus((next) => {
        setStatus(next);
        if (!next.syncing) refresh().catch(() => undefined);
      }),
    [refresh],
  );

  const run = useCallback(
    async (title: string, task: () => Promise<void>) => {
      try {
        await task();
      } catch (error) {
        Alert.alert(title, errorText(error));
      } finally {
        await refresh().catch(() => undefined);
      }
    },
    [refresh],
  );

  const login = useCallback(
    (email: string, password: string) =>
      run("Não foi possível entrar", async () => {
        await signIn(email, password);
        // First time on this phone: an empty cloud copy is started from the
        // phone; a cloud copy with data waits for the user's choice.
        await linkIfCloudEmpty(db);
      }),
    [db, run],
  );

  const logout = useCallback(
    () =>
      run("Não foi possível sair", async () => {
        const ok = await confirm(
          "Terminar sessão?",
          "As alterações deixam de ser enviadas para a nuvem até voltares a entrar. Nada é apagado.",
          "Terminar sessão",
        );
        if (ok) {
          await signOut();
          setComparison(null);
        }
      }),
    [run],
  );

  const sendNow = useCallback(
    () => run("Não foi possível enviar", () => syncNow(db)),
    [db, run],
  );

  const compare = useCallback(
    () =>
      run("Não foi possível comparar", async () => {
        setComparison(await compareWithCloud(db));
      }),
    [db, run],
  );

  const restore = useCallback(
    () =>
      run("Não foi possível restaurar", async () => {
        const data = await downloadCloudCopy();
        const total = totalRows(countDownloaded(data));
        if (total === 0) {
          Alert.alert(
            "A nuvem está vazia",
            "Não há nada para restaurar. Os dados do telemóvel ficaram como estavam.",
          );
          return;
        }
        const waiting = await getPendingCount(db);
        const warning =
          waiting > 0 && link === "linked"
            ? `\n\nAtenção: ${waiting} alterações deste telemóvel ainda não foram enviadas e perdem-se.`
            : "";
        const ok = await confirm(
          "Restaurar da nuvem?",
          `Os dados deste telemóvel (treinos, peso, dieta e agenda) são substituídos pelos da nuvem: ${total} registos. A aparência fica como está.${warning}\n\nSe tiveres dúvidas, exporta primeiro um backup.`,
          "Restaurar",
        );
        if (!ok) return;
        await restorePhone(db, data);
        Alert.alert("Restaurado", "Os dados da nuvem estão no telemóvel.");
      }),
    [db, link, run],
  );

  const replaceCloud = useCallback(
    () =>
      run("Não foi possível enviar", async () => {
        const ok = await confirm(
          "Substituir a nuvem?",
          "A cópia na nuvem fica igual a este telemóvel: o que só existe na nuvem é apagado lá. Os dados do telemóvel não mudam.",
          "Substituir",
        );
        if (ok) await replaceCloudWithPhone(db);
      }),
    [db, run],
  );

  return {
    configured,
    loaded,
    admin,
    user,
    link,
    pending,
    lastSyncAt,
    status,
    comparison,
    login,
    logout,
    sendNow,
    compare,
    restore,
    replaceCloud,
  };
}
