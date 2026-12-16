import type { User } from "@trainiq/client";
import { Image, View } from "react-native";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/** Foto de perfil en un círculo; sin foto, las iniciales sobre el color de la app. */
export function Avatar({ user, size = 44 }: { user?: Pick<User, "name" | "avatar"> | null; size?: number }) {
  const c = useColors();
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (user?.avatar) return <Image source={{ uri: user.avatar }} style={box} accessibilityIgnoresInvertColors />;
  return (
    <View style={[box, { backgroundColor: c.accentFill, alignItems: "center", justifyContent: "center" }]}>
      <T bold style={{ color: c.onAccent, fontSize: Math.round(size * 0.38) }}>{initials(user?.name ?? "")}</T>
    </View>
  );
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}
