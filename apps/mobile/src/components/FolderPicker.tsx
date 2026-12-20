import { useQuery } from "@tanstack/react-query";
import { Alert, Pressable, ScrollView, View } from "react-native";
import { api } from "../lib/api";
import { useColors } from "../lib/theme";
import { TextField } from "./fields";
import { T } from "./ui";
import { Icon } from "./Icon";

/** Carpeta de una plantilla: escribir una nueva o tocar una de las que ya hay. */
export function FolderPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const c = useColors();
  const folders = useQuery({ queryKey: ["templates", "folders"], queryFn: api.templates.folders });
  const existing = [...new Set([...(folders.data ?? []).map((f) => f.name), ...(value.trim() ? [value.trim()] : [])])].sort((a, b) => a.localeCompare(b, "es"));
  const chip = (on: boolean) => ({ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? `${c.accent}22` : "transparent" });
  // Las carpetas no existen aparte: se crean al dar a una plantilla un nombre de carpeta nuevo.
  const create = () =>
    Alert.prompt("Nueva carpeta", "La plantilla se guardará en ella.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Crear", onPress: (name?: string) => name?.trim() && onChange(name.trim().slice(0, 80)) },
    ]);
  return (
    <>
      <TextField label="Carpeta" value={value} onChange={onChange} placeholder="Sin carpeta (escribe una para crearla)" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
          <Pressable onPress={create} accessibilityLabel="Nueva carpeta" style={chip(false)}>
            <T small bold style={{ color: c.accent }}>＋ Nueva carpeta</T>
          </Pressable>
          {existing.map((f) => {
            const on = value.trim() === f;
            return (
              <Pressable
                key={f}
                onPress={() => onChange(on ? "" : f)}
                style={chip(on)}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Icon name="folder" color={c.text} size={14} glyph="📁" /><T small bold={on}>{f}</T></View>
              </Pressable>
            );
          })}
        </ScrollView>
    </>
  );
}
