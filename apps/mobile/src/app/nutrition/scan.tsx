import { normalizeBarcode, type BarcodeResult, type Meal } from "@trainiq/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Vibration, View } from "react-native";
import { Icon } from "../../components/Icon";
import { HeaderButton } from "../../components/Nutrition";
import { Button, Card, ErrorText, Loading, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { useColors } from "../../lib/theme";

/**
 * `/nutrition/scan?date&meal` (o `pick=1` para una receta): lee el código de barras y abre el
 * producto para elegir la cantidad. Si no está, se crea con una foto de la etiqueta o a mano.
 */
export default function Scan() {
  const c = useColors();
  const qc = useQueryClient();
  const { date, meal, pick } = useLocalSearchParams<{ date?: string; meal?: Meal; pick?: string }>();
  const target = { ...(date ? { date } : {}), ...(meal ? { meal } : {}), ...(pick ? { pick } : {}) };
  const [permission, ask] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const ai = useQuery({ queryKey: ["ai"], queryFn: api.ai.status, staleTime: 300_000 });
  // La cámara avisa muchas veces del mismo código: mientras hay uno en curso, el resto se ignora.
  const busy = useRef(false);
  const look = useMutation({
    mutationFn: (code: string): Promise<BarcodeResult> => api.foods.barcode(code),
    onSuccess: (r) => {
      if (!r.food) return;
      qc.setQueryData(["foods", "one", r.food.id], r.food);
      router.replace({ pathname: "/nutrition/food", params: { id: r.food.id, ...target } });
    },
  });
  const scanned = (data: string) => {
    const code = normalizeBarcode(data);
    if (busy.current || !code) return;
    busy.current = true;
    Vibration.vibrate();
    look.mutate(code);
  };
  const again = () => {
    look.reset();
    busy.current = false;
  };
  const create = (r: BarcodeResult, photo: boolean) =>
    router.replace({
      pathname: "/nutrition/food-edit",
      params: { barcode: r.barcode, ...(r.draft?.name ? { name: r.draft.name } : {}), ...(r.draft?.brand ? { brand: r.draft.brand } : {}), ...(photo ? { photo: "1" } : {}), ...target },
    });

  const header = <Stack.Screen options={{ headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} /> }} />;
  if (!permission) return <>{header}<Loading /></>;
  if (!permission.granted)
    return (
      <>
        {header}
        <Screen>
          <Card style={{ gap: 12 }}>
            <T bold>Trainiq necesita la cámara para leer el código de barras</T>
            <T muted>{permission.canAskAgain ? "Solo se usa para leer el código: no se guarda ninguna imagen." : "Actívala en Ajustes › Apps › Trainiq. También puedes escribir los números en el buscador."}</T>
            <Button title={permission.canAskAgain ? "Permitir la cámara" : "Abrir Ajustes"} kind="brand" onPress={() => void (permission.canAskAgain ? ask() : Linking.openSettings())} />
          </Card>
        </Screen>
      </>
    );
  const missing = look.data && !look.data.food ? look.data : null;
  return (
    <>
      {header}
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a"] }}
          onBarcodeScanned={(e) => scanned(e.data)}
        />
        <View style={styles.center} pointerEvents="none">
          <View style={styles.frame}>{look.isPending && <ActivityIndicator color="#fff" size="large" />}</View>
          <View style={styles.hint}><T style={{ color: "#fff" }}>{look.isPending ? "Buscando el producto…" : "Apunta al código de barras"}</T></View>
        </View>
        {missing || look.error ? (
          <View style={[styles.sheet, { backgroundColor: c.panel }]}>
            {missing ? (
              <>
                <T bold style={{ fontSize: 19 }}>{missing.draft?.name ? `«${missing.draft.name}» no tiene sus valores` : "Este producto no está"}</T>
                <T muted>Añádelo una vez y la próxima lo reconocerá.</T>
                {!!ai.data?.available && ai.data.enabled && <Button title="Fotografiar la etiqueta" kind="brand" onPress={() => create(missing, true)} />}
                <Button title="Escribir los datos a mano" kind="plain" onPress={() => create(missing, false)} />
              </>
            ) : (
              <ErrorText error={look.error} />
            )}
            <Button title="Escanear otro" kind="plain" onPress={again} />
          </View>
        ) : (
          <Pressable onPress={() => setTorch((t) => !t)} style={styles.torch} accessibilityRole="button" accessibilityState={{ selected: torch }} accessibilityLabel="Linterna">
            <Icon name={torch ? "flashlight.on.fill" : "flashlight.off.fill"} glyph="☼" color="#fff" size={24} />
          </Pressable>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 18, paddingBottom: 120 },
  frame: { width: 280, height: 160, borderRadius: 18, borderWidth: 3, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  hint: { backgroundColor: "rgba(0,0,0,0.6)", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8 },
  torch: { position: "absolute", bottom: 48, alignSelf: "center", width: 60, height: 60, borderRadius: 30, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 44, gap: 12 },
});
