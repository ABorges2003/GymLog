// The only place that creates the Supabase client. The URL and the
// publishable (public) key come from EXPO_PUBLIC_* variables, set in .env for
// development and in EAS / GitHub for builds; the key is public by design,
// Row Level Security protects the data. Without them the cloud copy is off.
import "expo-sqlite/localStorage/install";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppState } from "react-native";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;

// The session is kept in expo-sqlite's key/value storage (its own file, not
// the app database), so signing in once is enough; the token is renewed
// while the app is open.
export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: {
          storage: localStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

if (supabase) {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export function isCloudConfigured(): boolean {
  return supabase !== null;
}
