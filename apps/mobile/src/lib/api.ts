import { createClient } from "@trainiq/client";
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { reportNetwork } from "./offline";

/** API de producción (pública por Cloudflare). En desarrollo: EXPO_PUBLIC_API_URL. */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "https://trainiq.pliksys.com").replace(/\/$/, "");

const TOKEN_KEY = "trainiq.token";

/**
 * Sesión: el JWT se guarda en el llavero de iOS (SecureStore) y se mantiene en memoria
 * para que el cliente lo lea de forma síncrona.
 */
let token: string | null = null;
let ready = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const session = {
  async load() {
    if (ready) return; // ya leída: la app se ha vuelto a montar tras un fallo
    try {
      token = await SecureStore.getItemAsync(TOKEN_KEY);
    } catch {
      token = null;
    }
    ready = true;
    emit();
  },
  async signIn(t: string) {
    token = t;
    emit();
    await SecureStore.setItemAsync(TOKEN_KEY, t);
  },
  async signOut() {
    token = null;
    emit();
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

/** { ready, signedIn } reactivo. */
export function useSession() {
  const snapshot = useSyncExternalStore(session.subscribe, () => `${ready}|${token ? 1 : 0}`);
  return { ready: snapshot.startsWith("true"), signedIn: snapshot.endsWith("1") };
}

export const api = createClient({
  baseUrl: API_URL,
  getToken: () => token,
  onUnauthorized: () => {
    if (token) void session.signOut();
  },
  onNetwork: reportNetwork,
});
