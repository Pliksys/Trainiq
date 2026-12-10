import { Alert } from "react-native";
import { api } from "./api";

/**
 * Pide confirmación y borra una actividad (suelta o parte de un entreno). Si vino de
 * Garmin, la API la recuerda para no volver a importarla.
 */
export function askDeleteActivity(a: { id: string; title?: string | null }, onDone: () => void): void {
  Alert.alert("Eliminar actividad", `¿Eliminar${a.title ? ` «${a.title}»` : " la actividad"}? Si vino de Garmin, no se volverá a importar.`, [
    { text: "Cancelar", style: "cancel" },
    {
      text: "Eliminar",
      style: "destructive",
      onPress: () =>
        void api.activities
          .remove(a.id)
          .then(onDone)
          .catch((e: unknown) => Alert.alert("No se pudo eliminar", e instanceof Error ? e.message : String(e))),
    },
  ]);
}
