import { useSQLiteContext } from "expo-sqlite";
import { useEffect } from "react";
import { AppState } from "react-native";

import { autoSync } from "@/sync/cloud-sync";

// While the app is open, checks every minute for changes to send.
const INTERVAL_MS = 60_000;

// Sends the changes to the cloud copy in the background: when the app opens,
// when it comes back, when it goes to the background and every minute while
// it is open. Does nothing when the cloud copy is off. Renders nothing; must
// be inside SQLiteProvider.
export function CloudSyncRunner() {
  const db = useSQLiteContext();

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => autoSync(db), INTERVAL_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };

    autoSync(db);
    start();
    const subscription = AppState.addEventListener("change", (state) => {
      // Going to the background also sends what is left, while it still can.
      autoSync(db);
      if (state === "active") start();
      else stop();
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [db]);

  return null;
}
