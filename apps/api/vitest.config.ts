import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Varios tests arrancan su propia base de datos (PGlite y todas las migraciones) dentro del
    // test: en la CI pasaban de 4,5 s y a veces superaban los 5 s que da Vitest por defecto.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
