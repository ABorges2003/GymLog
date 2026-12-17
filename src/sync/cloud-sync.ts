import type { SQLiteDatabase } from "expo-sqlite";

import {
  getPendingCount,
  getSyncState,
  setSyncState,
} from "@/db/repositories/sync";

import { supabase } from "./client";
import type { CloudStore } from "./cloud-store";
import { createSupabaseStore } from "./supabase-store";
import {
  compareCounts,
  downloadCloud,
  getCloudCounts,
  mirrorToCloud,
  pushChanges,
  restoreFromCloud,
  totalRows,
  type CloudData,
  type CountComparison,
  type TableCounts,
} from "./sync";

// The cloud copy as the app uses it: signing in, linking this phone to the
// cloud copy, and sending changes in the background. The phone always keeps
// working on its own; a failed sync only leaves the changes for next time.

export type CloudUser = { id: string; email: string };

export async function getCloudUser(): Promise<CloudUser | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email ?? "" } : null;
}

export async function signIn(email: string, password: string): Promise<void> {
  if (!supabase) throw new Error("A cópia na nuvem não está configurada.");
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw new Error(error.message);
}

// Signing out only stops the syncing: nothing is deleted on either side, and
// the changes keep being noted for when the user signs in again.
export async function signOut(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

// Same minimum as the create-user function.
export const MIN_PASSWORD_LENGTH = 8;

export async function changePassword(password: string): Promise<void> {
  if (!supabase) throw new Error("A cópia na nuvem não está configurada.");
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `A palavra-passe tem de ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
    );
  }
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.message);
}

// Whether the signed-in user may create accounts for others (a row in
// public.app_admins, only added in the Supabase SQL Editor). Only decides
// whether the screen is shown: the create-user function checks it again.
export async function isAdmin(): Promise<boolean> {
  const user = await getCloudUser();
  if (!supabase || !user) return false;
  const { data, error } = await supabase
    .from("app_admins")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  return !error && data !== null;
}

const CREATE_ERRORS: Record<string, string> = {
  not_signed_in: "Não tens sessão iniciada.",
  not_admin: "A tua conta não pode criar contas.",
  invalid_email: "O email não é válido.",
  invalid_password: `A palavra-passe tem de ter entre ${MIN_PASSWORD_LENGTH} e 72 caracteres.`,
  email_exists: "Já existe uma conta com este email.",
};

// Creates an account for someone else through the create-user function
// (supabase/functions/create-user), which holds the secret key.
export async function createAccount(
  email: string,
  password: string,
): Promise<void> {
  if (!supabase) throw new Error("A cópia na nuvem não está configurada.");
  const { error } = await supabase.functions.invoke("create-user", {
    body: { email: email.trim(), password },
  });
  if (!error) return;
  let code = "";
  try {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      const body = (await context.json()) as { error?: unknown };
      code = typeof body.error === "string" ? body.error : "";
    }
  } catch {
    // Not a reply from the function (e.g. no internet).
  }
  throw new Error(
    CREATE_ERRORS[code] ??
      `Não foi possível criar a conta (${error.message}). Confirma que tens internet.`,
  );
}

async function getStore(): Promise<{ user: CloudUser; store: CloudStore }> {
  const user = await getCloudUser();
  if (!supabase || !user) throw new Error("Não tens sessão iniciada.");
  return { user, store: createSupabaseStore(supabase, user.id) };
}

// One sync at a time (the background one and the buttons).
let running: Promise<unknown> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = running.then(task, task);
  running = next.catch(() => undefined);
  return next;
}

// Status for the cloud screen, updated after each attempt.
export type SyncStatus = {
  syncing: boolean;
  lastError: string | null;
};
let status: SyncStatus = { syncing: false, lastError: null };
const listeners = new Set<(status: SyncStatus) => void>();

function setStatus(next: Partial<SyncStatus>): void {
  status = { ...status, ...next };
  for (const listener of listeners) listener(status);
}

export function getSyncStatus(): SyncStatus {
  return status;
}

export function subscribeSyncStatus(
  listener: (status: SyncStatus) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function tracked<T>(task: () => Promise<T>): Promise<T> {
  return exclusive(async () => {
    setStatus({ syncing: true });
    try {
      const result = await task();
      setStatus({ syncing: false, lastError: null });
      return result;
    } catch (error) {
      setStatus({ syncing: false, lastError: message(error) });
      throw error;
    }
  });
}

// What the phone needs before syncing on its own:
// - "off": no cloud configured in this build, or not signed in;
// - "choose": signed in, but this phone was never linked and the cloud
//   already has data (e.g. a new phone): the user picks restore or replace;
// - "linked": changes are sent automatically.
export type LinkState = "off" | "choose" | "linked";

export async function getLinkState(db: SQLiteDatabase): Promise<LinkState> {
  const user = await getCloudUser();
  if (!user) return "off";
  return (await getSyncState(db, "linked_user")) === user.id
    ? "linked"
    : "choose";
}

// Right after signing in on a phone not linked yet. An empty cloud copy is
// started from the phone (only reads it). If the cloud already has data,
// nothing happens and "choose" is returned, so the user decides.
export async function linkIfCloudEmpty(db: SQLiteDatabase): Promise<LinkState> {
  return tracked(async () => {
    const { user, store } = await getStore();
    if ((await getSyncState(db, "linked_user")) === user.id) return "linked";
    if (totalRows(await getCloudCounts(store)) > 0) return "choose";
    await mirrorToCloud(db, store);
    await setSyncState(db, "linked_user", user.id);
    return "linked";
  });
}

// Makes the cloud copy equal to this phone and links it (user confirmed).
export async function replaceCloudWithPhone(db: SQLiteDatabase): Promise<void> {
  await tracked(async () => {
    const { user, store } = await getStore();
    await mirrorToCloud(db, store);
    await setSyncState(db, "linked_user", user.id);
  });
}

export async function downloadCloudCopy(): Promise<CloudData> {
  return tracked(async () => downloadCloud((await getStore()).store));
}

// Replaces the phone's data with the downloaded copy (user confirmed) and
// links the phone. The restored rows are sent back once (no harm: they are
// replaced by key).
export async function restorePhone(
  db: SQLiteDatabase,
  data: CloudData,
): Promise<void> {
  await tracked(async () => {
    const { user } = await getStore();
    await restoreFromCloud(db, data);
    await setSyncState(db, "linked_user", user.id);
  });
}

// Sends the pending changes now (button). Only on a linked phone.
export async function syncNow(db: SQLiteDatabase): Promise<void> {
  await tracked(async () => {
    const { user, store } = await getStore();
    if ((await getSyncState(db, "linked_user")) !== user.id) {
      throw new Error("Este telemóvel ainda não está ligado à nuvem.");
    }
    await pushChanges(db, store);
  });
}

// Background sync: quietly does nothing when off, not linked or with nothing
// to send; errors only go to the status (the changes stay for next time).
export async function autoSync(db: SQLiteDatabase): Promise<void> {
  try {
    if ((await getLinkState(db)) !== "linked") return;
    if ((await getPendingCount(db)) === 0) return;
    await syncNow(db);
  } catch {
    // Kept in the status; tried again later.
  }
}

export async function compareWithCloud(
  db: SQLiteDatabase,
): Promise<CountComparison> {
  return tracked(async () => compareCounts(db, (await getStore()).store));
}

export function countDownloaded(data: CloudData): TableCounts {
  const counts = {} as TableCounts;
  for (const [table, rows] of Object.entries(data)) {
    counts[table as keyof TableCounts] = rows.length;
  }
  return counts;
}
