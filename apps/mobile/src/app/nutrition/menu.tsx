import type { MenuWeekView } from "@trainiq/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useMenu } from "../../components/HomeMenu";
import { HeaderButton, SoftButton } from "../../components/Nutrition";
import { TextField, pickFrom } from "../../components/fields";
import { ListRow, ListSection } from "../../components/list";
import { Button, Card, ErrorText, Loading, Row, Screen, T } from "../../components/ui";
import { api } from "../../lib/api";
import { fmt } from "../../lib/format";
import { photoForAi } from "../../lib/photo";

/** `/nutrition/menu?week`: pasar el menú de casa escrito (o dictado con el teclado), en foto o uno anterior. */
export default function Menu() {
  const { week } = useLocalSearchParams<{ week: string }>();
  const q = useMenu(week);
  if (!q.data) return q.error ? <Screen><ErrorText error={q.error} /></Screen> : <Loading />;
  return <Form v={q.data} />;
}

function Form({ v }: { v: MenuWeekView }) {
  const qc = useQueryClient();
  const [text, setText] = useState(v.text);
  const [people, setPeople] = useState(v.people);
  const send = useMutation({
    mutationFn: async (photo: "camera" | "library" | null) => {
      const image = photo && (await photoForAi(photo));
      if (photo && !image) return null;
      return api.nutrition.prepareMenu({ week: v.weekStart, people, text: image ? "" : text.trim(), ...(image ? { image } : {}) });
    },
    onSuccess: (next) => {
      if (!next) return;
      qc.setQueryData(["nutrition", "menu", v.weekStart], next);
      router.dismissTo("/nutricion?ver=semana");
    },
  });
  const adults = (n: number) => `${n} ${n === 1 ? "adulto" : "adultos"}`;
  const options = [1, 2, 3, 4, 5, 6];
  return (
    <>
      <Stack.Screen options={{ headerLeft: () => <HeaderButton title="Cancelar" onPress={() => router.back()} /> }} />
      <Screen>
        <Card style={{ gap: 12 }}>
          <TextField multiline label={`Semana del ${fmt.short(v.weekStart)}`} placeholder={"Lunes: lentejas; tortilla y ensalada\nMartes: arroz con pollo; crema de calabacín"} value={text} onChange={setText} />
          <Row><SoftButton icon="camera" glyph="◉" title="Foto del menú" onPress={() => !send.isPending && pickFrom("Foto del menú", ["Hacer una foto", "Elegir de la fototeca"], (i) => send.mutate(i ? "library" : "camera"))} /></Row>
        </Card>
        <T muted small style={{ paddingHorizontal: 16 }}>Escríbelo como lo tengáis en casa, un día por línea. También puedes dictarlo con el micrófono del teclado.</T>
        <ListSection footer={v.status === "ready" ? "Sustituye lo previsto desde hoy. Lo ya apuntado no cambia." : undefined}>
          <ListRow label="Cocináis para" value={adults(people)} onPress={() => pickFrom("¿Para cuántos cocináis?", options.map(adults), (i) => setPeople(options[i]!))} />
        </ListSection>
        <ErrorText error={send.error} />
        <Button kind="brand" title="Preparar la semana" disabled={!text.trim()} loading={send.isPending} onPress={() => send.mutate(null)} />
        {v.previous.length > 0 && (
          <ListSection title="Usar otra vez">
            {v.previous.map((p) => <ListRow key={p.weekStart} label={`Menú del ${fmt.short(p.weekStart)}`} onPress={() => setText(p.text)} />)}
          </ListSection>
        )}
      </Screen>
    </>
  );
}
