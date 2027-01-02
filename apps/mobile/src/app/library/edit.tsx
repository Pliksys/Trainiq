import type { WorkoutTemplate } from "@trainiq/client";
import { SPORTS, SPORT_LABELS, defaultStructure, estimateStructure, isEndurance, thresholdFamily, type Sport, type WorkoutStructure } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet } from "react-native";
import { FolderPicker } from "../../components/FolderPicker";
import { NumField, TextField } from "../../components/fields";
import { StepStrip } from "../../components/Session";
import { StructureEditor } from "../../components/StructureEditor";
import { Button, Card, ErrorText, Loading, Row, Screen, SportDot, T } from "../../components/ui";
import { api } from "../../lib/api";
import { fmt } from "../../lib/format";
import { sportColor, useColors } from "../../lib/theme";

/**
 * Crear una plantilla desde cero o editar una de la biblioteca: deporte, título, carpeta,
 * descripción y pasos (el mismo constructor que los entrenos, sin fecha).
 * `/library/edit?id=…` edita; `/library/edit?folder=…&sport=…` crea.
 */
export default function EditTemplateScreen() {
  const params = useLocalSearchParams<{ id?: string; folder?: string; sport?: Sport }>();
  const list = useQuery({ queryKey: ["templates"], queryFn: api.templates.list, enabled: !!params.id });
  if (params.id && list.isPending) return <Loading />;
  const t = params.id ? list.data?.find((x) => x.id === params.id) : undefined;
  if (params.id && !t) return <Screen><ErrorText error={list.error ?? new Error("Plantilla no encontrada")} /></Screen>;
  return <Editor template={t} folder={params.folder ?? ""} sport={params.sport} />;
}

function Editor({ template, folder: initialFolder, sport: initialSport }: { template?: WorkoutTemplate; folder: string; sport?: Sport }) {
  const qc = useQueryClient();
  const c = useColors();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  const [sport, setSport] = useState<Sport>(template?.sport ?? initialSport ?? "run");
  const [title, setTitle] = useState(template?.title ?? "");
  const [folder, setFolder] = useState(template?.folder ?? initialFolder);
  const [description, setDescription] = useState(template?.description ?? "");
  const [structure, setStructure] = useState<WorkoutStructure>(template?.structure ?? defaultStructure(sport));
  const hasPlan = !!template?.structure?.items.length || !!template?.strength?.blocks.length;
  const [duration, setDuration] = useState<number | null>(hasPlan ? null : (template?.plannedDurationS ?? null));
  const [tss, setTss] = useState<number | null>(hasPlan ? null : (template?.plannedTss ?? null));

  const endurance = isEndurance(sport);
  const steps = endurance && structure.items.length > 0;
  const estimate = steps ? estimateStructure(structure, sport, me.data ?? {}) : null;
  const strength = sport === "strength";

  const changeSport = (s: Sport) => {
    if (thresholdFamily(s) !== thresholdFamily(sport) && structure.items.length) {
      Alert.alert("Cambiar deporte", "Los pasos usan objetivos de otro deporte. ¿Borrarlos?", [
        { text: "Mantener", onPress: () => setSport(s) },
        { text: "Borrar pasos", style: "destructive", onPress: () => (setSport(s), setStructure(defaultStructure(s))) },
      ]);
    } else setSport(s);
  };

  const save = useMutation({
    mutationFn: () => {
      const body = {
        sport,
        title: title.trim() || SPORT_LABELS[sport],
        folder: folder.trim() || null,
        description: description.trim(),
        structure: steps ? structure : null,
        // La fuerza por bloques se edita en la web: se conserva tal cual.
        strength: strength ? (template?.strength ?? null) : null,
        plannedDurationS: steps ? null : duration,
        plannedTss: steps ? null : tss,
      };
      return template ? api.templates.update(template.id, body) : api.templates.create(body);
    },
    onSuccess: (t) => {
      void qc.invalidateQueries({ queryKey: ["templates"] });
      if (template) router.back();
      else router.replace(`/library/${t.id}`);
    },
  });

  return (
    <>
      <Stack.Screen
        options={{
          title: template ? "Editar plantilla" : "Nueva plantilla",
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={8}>
              <T style={{ color: c.accent }}>Cancelar</T>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={() => save.mutate()} disabled={save.isPending} hitSlop={8}>
              <T style={{ color: c.accent, fontWeight: "700", opacity: save.isPending ? 0.5 : 1 }}>Guardar</T>
            </Pressable>
          ),
        }}
      />
      <Screen>
        <ErrorText error={save.error} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {SPORTS.map((s) => (
            <Pressable
              key={s}
              onPress={() => changeSport(s)}
              style={[styles.chip, { borderColor: s === sport ? sportColor(s) : c.border, backgroundColor: s === sport ? c.panel : "transparent" }]}
            >
              <SportDot sport={s} size={8} />
              <T small bold={s === sport}>{SPORT_LABELS[s]}</T>
            </Pressable>
          ))}
        </ScrollView>

        <Card>
          <TextField label="Título" value={title} onChange={setTitle} placeholder={SPORT_LABELS[sport]} />
          <FolderPicker value={folder} onChange={setFolder} />
          <TextField label="Descripción" value={description} onChange={setDescription} placeholder="Objetivo, indicaciones…" multiline />
        </Card>

        {endurance && (
          <Card title="Pasos">
            {steps && <StepStrip structure={structure} sport={sport} me={me.data} />}
            {estimate && (
              <T muted small>
                Con tus umbrales de ahora: {fmt.dur(estimate.durationS)} · {fmt.dist(estimate.distanceM)} · {Math.round(estimate.tss)} TSS
              </T>
            )}
            <StructureEditor sport={sport} value={structure} onChange={setStructure} />
            <T muted small>Usa % de FTP, ritmo o FC umbral: la plantilla seguirá valiendo aunque cambien tus umbrales.</T>
          </Card>
        )}

        {strength && (
          <Card title="Fuerza">
            <T muted small>
              {template?.strength?.blocks.length
                ? `${template.strength.blocks.length} bloques. Los ejercicios y series se editan en la web; aquí se mantienen.`
                : "Los ejercicios se añaden en la web, pidiéndoselo a la IA por MCP o guardando un entreno de fuerza desde su menú."}
            </T>
          </Card>
        )}

        {!steps && !template?.strength?.blocks.length && (
          <Card title="Planificado">
            <Row style={{ gap: 10, alignItems: "flex-start" }}>
              <NumField label="Duración" mode="duration" value={duration} onChange={setDuration} />
              <NumField label="TSS" value={tss} onChange={setTss} placeholder="auto" />
            </Row>
          </Card>
        )}
        <Button title={template ? "Guardar cambios" : "Guardar en la biblioteca"} kind="brand" onPress={() => save.mutate()} loading={save.isPending} />
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
});
