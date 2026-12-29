import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable } from "react-native";
import { api } from "../lib/api";
import { Avatar } from "./Avatar";

/** La foto de arriba a la derecha de cada pestaña: abre el perfil y la configuración. */
export function ProfileButton() {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me.get });
  return (
    <Pressable onPress={() => router.push("/ajustes")} hitSlop={8} accessibilityRole="button" accessibilityLabel="Perfil y configuración">
      <Avatar user={me.data} size={34} />
    </Pressable>
  );
}
