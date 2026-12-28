import type { ProfilePatch } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";
import { api } from "./api";

/** Perfil del usuario y guardado inmediato de un cambio (Cuenta, Métricas). */
export function useProfile() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const update = useMutation({
    mutationFn: (patch: ProfilePatch) => api.me.update(patch),
    onSuccess: (u) => {
      qc.setQueryData(["me"], u);
      for (const k of ["dashboard", "calendar", "workout", "activity", "weight"]) void qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => Alert.alert("No se ha guardado", e instanceof Error ? e.message : String(e)),
  });
  return { me, save: (patch: ProfilePatch) => update.mutate(patch), saving: update.isPending };
}

/** Texto → número positivo, o null si está vacío; undefined si no es válido. */
export function parseNum(text: string): number | null | undefined {
  if (!text) return null;
  const v = Number(text.replace(",", "."));
  return Number.isFinite(v) && v > 0 ? v : undefined;
}
