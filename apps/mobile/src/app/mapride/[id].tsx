import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { openInMapRide } from "../../lib/mapride";

/**
 * `trainiq://mapride/<id>`: el botón «MapRide» del widget. Un widget solo puede abrir su
 * propia app, así que pasa por aquí: abre el entreno en MapRide y deja la sesión debajo.
 */
export default function OpenInMapRide() {
  const { id } = useLocalSearchParams<{ id: string }>();
  useEffect(() => {
    if (!id) return;
    router.replace({ pathname: "/workout/[id]", params: { id } });
    void openInMapRide(id);
  }, [id]);
  return null;
}
