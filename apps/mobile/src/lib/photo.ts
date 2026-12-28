import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

/** Una foto de la cámara o la fototeca, reducida a lo que lee bien la IA. Null si se cancela. */
export async function photoForAi(from: "camera" | "library"): Promise<string | null> {
  if (from === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error("Trainiq no tiene permiso para usar la cámara: actívalo en Ajustes › Apps › Trainiq.");
  const r = await (from === "camera" ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({ mediaTypes: ["images"], quality: 1 });
  const asset = r.canceled ? null : r.assets[0];
  if (!asset) return null;
  const k = Math.min(1, 1600 / Math.max(asset.width, asset.height));
  const img = await ImageManipulator.manipulate(asset.uri).resize({ width: Math.round(asset.width * k), height: Math.round(asset.height * k) }).renderAsync();
  const out = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
  if (!out.base64) throw new Error("No se pudo procesar la foto");
  return `data:image/jpeg;base64,${out.base64}`;
}
