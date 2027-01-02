import type { ProfilePatch } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { ListInput, ListSection } from "../../components/list";
import { ErrorText, Loading, Screen } from "../../components/ui";
import { parseNum, useProfile } from "../../lib/profile";

/** Métricas corporales: peso y pulsos de reposo y máximo (los umbrales están en Zonas). */
export default function Metricas() {
  const { me, save } = useProfile();
  if (me.isPending) return <Loading />;
  const u = me.data;
  if (!u) return <SceneScreen><ErrorText error={me.error} /></SceneScreen>;
  const num = (key: "weightKg" | "heightCm" | "restHr" | "maxHr", round: boolean) => (t: string) => {
    const v = parseNum(t);
    if (v === undefined) return;
    save({ [key]: v == null ? null : round ? Math.round(v) : Math.round(v * 10) / 10 } as ProfilePatch);
  };
  return (
    <SceneScreen>
      <ListSection title="Cuerpo" footer="El peso se usa para los W/kg y se actualiza con cada pesaje. La altura, para el IMC y la composición corporal.">
        <ListInput label="Peso" value={u.weightKg != null ? String(u.weightKg) : ""} suffix="kg" keyboardType="decimal-pad" onCommit={num("weightKg", false)} />
        <ListInput label="Altura" value={u.heightCm != null ? String(u.heightCm) : ""} suffix="cm" keyboardType="number-pad" onCommit={num("heightCm", true)} />
      </ListSection>
      <ListSection title="Frecuencia cardíaca" footer="La FC umbral y los umbrales de potencia y ritmo están en Zonas.">
        <ListInput label="FC en reposo" value={u.restHr != null ? String(u.restHr) : ""} suffix="ppm" keyboardType="number-pad" onCommit={num("restHr", true)} />
        <ListInput label="FC máxima" value={u.maxHr != null ? String(u.maxHr) : ""} suffix="ppm" keyboardType="number-pad" onCommit={num("maxHr", true)} />
      </ListSection>
    </SceneScreen>
  );
}
