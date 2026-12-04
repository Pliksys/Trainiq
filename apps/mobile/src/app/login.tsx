import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, TextInput, View } from "react-native";
import { Button, ErrorText, T } from "../components/ui";
import { API_URL, api, session } from "../lib/api";
import { useColors } from "../lib/theme";

export default function Login() {
  const c = useColors();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: () => api.auth.login(email.trim(), password),
    onSuccess: (r) => session.signIn(r.token),
  });
  const input = {
    backgroundColor: c.panel,
    color: c.text,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
  } as const;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 12 }}>
        <T style={{ fontSize: 40, fontWeight: "800", marginBottom: 4 }}>
          Train<T style={{ fontSize: 40, fontWeight: "800", color: c.accent }}>iq</T>
        </T>
        <T muted style={{ marginBottom: 16 }}>Planifica y analiza tus entrenos.</T>
        <TextInput
          style={input}
          placeholder="Correo"
          placeholderTextColor={c.muted}
          autoCapitalize="none"
          autoComplete="email"
          textContentType="username"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={input}
          placeholder="Contraseña"
          placeholderTextColor={c.muted}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={() => login.mutate()}
          returnKeyType="go"
        />
        <ErrorText error={login.error} />
        <Button title="Entrar" onPress={() => login.mutate()} loading={login.isPending} disabled={!email || !password} />
        <T muted small style={{ textAlign: "center", marginTop: 12 }}>{API_URL.replace(/^https?:\/\//, "")}</T>
      </View>
    </KeyboardAvoidingView>
  );
}
