import { Linking } from "react-native";
import { API_URL } from "./api";

/**
 * Abre el entreno en la app MapRide (rodillo). Si no está instalada, se abre la página de
 * Trainiq que lo explica (y que en el ordenador da un QR).
 */
export async function openInMapRide(id: string) {
  try {
    await Linking.openURL(`mapride://trainiq-workout/${encodeURIComponent(id)}`);
  } catch {
    await Linking.openURL(`${API_URL}/mapride/${encodeURIComponent(id)}`);
  }
}
