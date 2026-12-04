import { createClient } from "@trainiq/client";

const TOKEN_KEY = "trainiq.token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export const api = createClient({
  baseUrl: import.meta.env.VITE_API_URL ?? "",
  getToken: tokenStore.get,
  onUnauthorized: () => {
    if (tokenStore.get()) {
      tokenStore.clear();
      window.location.assign("/login");
    }
  },
});
