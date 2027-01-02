import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SceneScreen } from "../../components/home/Terrain";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { TextField } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { ErrorText, T } from "../../components/ui";
import { api } from "../../lib/api";

/** Localidad para el tiempo: buscador de Open-Meteo. Solo se guarda la ciudad (no el GPS). */
export default function Localidad() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);
  const results = useQuery({ queryKey: ["places", q], queryFn: () => api.weather.places(q), enabled: q.length >= 2 });
  const save = useMutation({
    mutationFn: (p: { name: string; lat: number; lon: number } | null) => api.me.update({ weatherPlace: p }),
    onSuccess: () => {
      for (const k of ["me", "weather", "alerts"]) void qc.invalidateQueries({ queryKey: [k] });
      router.back();
    },
  });
  const current = me.data?.weatherPlace;
  return (
    <SceneScreen>
      {current && (
        <ListSection title="Ahora">
          <ListRow label={current.name} />
          <ListRow label="Quitar localidad" tone="danger" onPress={() => save.mutate(null)} />
        </ListSection>
      )}
      <TextField label="Buscar ciudad" value={text} onChange={setText} placeholder="p. ej. Sant Cugat" />
      {(results.data ?? []).length > 0 && (
        <ListSection>
          {results.data!.map((p) => (
            <ListRow key={`${p.lat},${p.lon}`} label={p.name} value={p.detail} onPress={() => save.mutate({ name: p.name, lat: p.lat, lon: p.lon })} />
          ))}
        </ListSection>
      )}
      {q.length >= 2 && results.data?.length === 0 && <T muted>Sin resultados.</T>}
      <ErrorText error={results.error ?? save.error} />
      <T muted small>Para la previsión del entreno de hoy, las carreras y los avisos (Open-Meteo). Solo la ciudad: no se usa tu ubicación.</T>
    </SceneScreen>
  );
}
