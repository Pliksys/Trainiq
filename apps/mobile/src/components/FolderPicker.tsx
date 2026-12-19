import type { WorkoutTemplate } from "@trainiq/client";
import { Pressable, ScrollView } from "react-native";
import { templateFolders } from "../lib/templates";
import { useColors } from "../lib/theme";
import { TextField } from "./fields";
import { T } from "./ui";

/** Carpeta de una plantilla: escribir una nueva o tocar una de las que ya hay. */
export function FolderPicker({ value, onChange, folders }: { value: string; onChange: (v: string) => void; folders: readonly WorkoutTemplate[] }) {
  const c = useColors();
  const existing = templateFolders(folders);
  return (
    <>
      <TextField label="Carpeta" value={value} onChange={onChange} placeholder="Sin carpeta (escribe una para crearla)" />
      {existing.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }} keyboardShouldPersistTaps="handled">
          {existing.map((f) => {
            const on = value.trim() === f;
            return (
              <Pressable
                key={f}
                onPress={() => onChange(on ? "" : f)}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? `${c.accent}22` : "transparent" }}
              >
                <T small bold={on}>📁 {f}</T>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </>
  );
}
