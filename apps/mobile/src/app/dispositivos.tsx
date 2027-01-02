import { router } from "expo-router";
import { SceneScreen } from "../components/home/Terrain";
import { useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { Heart } from "../components/HeartRate";
import { Icon } from "../components/Icon";
import { ListRow, ListSection, ListSwitch } from "../components/list";
import { Row, T } from "../components/ui";
import { bleAvailable, scanHeartRate, type FoundDevice } from "../lib/ble";
import { forgetHeartRate, holdHeartRate, pairHeartRate, setAutoHeartRate, useHeartRate } from "../lib/heartRate";
import { forgetScale, setAutoScale, useScale } from "../lib/scale";
import { useColors } from "../lib/theme";

const SCAN_S = 30;

/** Configuración → Dispositivos: el pulsómetro Bluetooth del modo entreno y la báscula. */
export default function Dispositivos() {
  const hr = useHeartRate();
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState<FoundDevice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const alive = useRef(true);

  useEffect(() => holdHeartRate("dispositivos"), []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop.current?.();
    };
  }, []);

  const scan = async () => {
    setFound([]);
    setError(null);
    setScanning(true);
    try {
      const s = await scanHeartRate(
        SCAN_S,
        (d) => setFound((list) => [...list.filter((x) => x.id !== d.id), d].sort((a, b) => b.rssi - a.rssi)),
        () => setScanning(false),
      );
      // Se salió de la pantalla mientras iOS pedía permiso.
      if (alive.current) stop.current = s;
      else s();
    } catch (e) {
      setScanning(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const pair = (d: FoundDevice) => {
    stop.current?.();
    setFound([]);
    pairHeartRate(d);
  };
  const forget = () =>
    Alert.alert(`¿Olvidar ${hr.device?.name}?`, "Para volver a usarlo tendrás que buscarlo otra vez.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Olvidar", style: "destructive", onPress: forgetHeartRate },
    ]);

  if (!bleAvailable) return <SceneScreen><T muted>El pulsómetro necesita la app instalada desde TestFlight, con Bluetooth.</T></SceneScreen>;
  const choosing = scanning || found.length > 0;
  return (
    <SceneScreen>
      {hr.device && !choosing ? (
        <Paired hr={hr} />
      ) : (
        <View style={{ alignItems: "center", gap: 8, paddingVertical: 14 }}>
          <Heart status={scanning ? "find" : "none"} size={56} />
          <T bold style={{ fontSize: 18 }}>{scanning ? "Buscando pulsómetros…" : found.length ? "Elige tu pulsómetro" : "Aún no tienes pulsómetro"}</T>
          <T muted style={{ textAlign: "center" }}>
            {choosing ? "Póntelo: casi todos se encienden al notar la piel." : "Empareja uno para ver tu pulso y tus zonas en los entrenos de fuerza y movilidad."}
          </T>
        </View>
      )}
      {error && <T style={{ textAlign: "center" }}>{error}</T>}

      {found.length > 0 && (
        <ListSection title="Encontrados">
          {found.map((d) => (
            <ListRow key={d.id} left={<Heart status="none" />} label={d.name} right={<Signal rssi={d.rssi} />} tone="accent" onPress={() => pair(d)} />
          ))}
        </ListSection>
      )}

      {hr.device && !choosing && (
        <ListSection title="En los entrenos" footer="En los de fuerza y movilidad que haces con la app. Usa tus zonas de FC de Configuración › Zonas.">
          <ListSwitch label="Conectar al abrir un entreno" value={hr.auto} onChange={setAutoHeartRate} />
        </ListSection>
      )}

      <ListSection footer={hr.device && !choosing ? undefined : "Sirve cualquiera con Bluetooth; los que son solo ANT+, no. Si no sale el tuyo, humedece los electrodos y comprueba que no esté conectado a otra app."}>
        {scanning ? (
          <ListRow label="Dejar de buscar" tone="accent" onPress={() => stop.current?.()} />
        ) : (
          <ListRow label={hr.device ? "Buscar otro" : found.length ? "Volver a buscar" : "Buscar pulsómetro"} tone="accent" onPress={() => void scan()} />
        )}
        {hr.device && !choosing && <ListRow label="Olvidar este pulsómetro" tone="danger" onPress={forget} />}
        {found.length > 0 && !scanning && <ListRow label="Cancelar" tone="accent" onPress={() => setFound([])} />}
      </ListSection>

      {!choosing && <Scale />}
    </SceneScreen>
  );
}

/** La báscula no se empareja: se guarda sola con el primer pesaje. */
function Scale() {
  const { device, auto } = useScale();
  const forget = () =>
    Alert.alert("¿Olvidar la báscula?", "Tus pesajes no se borran. Se volverá a guardar la próxima vez que te peses.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Olvidar", style: "destructive", onPress: forgetScale },
    ]);
  return (
    <ListSection
      title="Báscula Xiaomi"
      footer={device ? "Con la app abierta en Inicio, súbete a la báscula y se abre el pesaje." : "Mi Body Composition Scale. Pésate una vez y queda guardada."}
    >
      {device && <ListRow label="Mi Body Composition Scale" value="Guardada" />}
      {device && <ListSwitch label="Detectarla con Inicio abierto" value={auto} onChange={setAutoScale} />}
      <ListRow label="Pesarme" tone="accent" onPress={() => router.push("/peso/pesar")} />
      {device && <ListRow label="Olvidar esta báscula" tone="danger" onPress={forget} />}
    </ListSection>
  );
}

function Paired({ hr }: { hr: ReturnType<typeof useHeartRate> }) {
  const c = useColors();
  const text = hr.error ?? { none: "", idle: "Sin conectar", find: hr.connected ? "Conectado, esperando el pulso. ¿Lo llevas puesto?" : "Buscando… ¿lo llevas puesto?", on: "Conectado", lost: "Sin señal. Reintentando…" }[hr.status];
  return (
    <ListSection>
      <View style={{ alignItems: "center", gap: 6, padding: 18 }}>
        <Row style={{ gap: 12 }}>
          <Heart status={hr.status} size={40} />
          {hr.bpm != null && <T style={{ fontSize: 48, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{hr.bpm}</T>}
          {hr.bpm != null && <T muted>ppm</T>}
        </Row>
        <T bold>{hr.device!.name}</T>
        <T small style={{ textAlign: "center", color: hr.status === "on" ? c.ok : hr.error || hr.status === "lost" ? c.warn : c.muted }}>{text}</T>
      </View>
      {hr.battery != null && <ListRow label="Batería" value={`${hr.battery} %`} />}
    </ListSection>
  );
}

/** Intensidad de la señal, para distinguir el tuyo del de al lado. */
function Signal({ rssi }: { rssi: number }) {
  const c = useColors();
  const label = rssi > -60 ? "Muy cerca" : rssi > -75 ? "Cerca" : "Lejos";
  return (
    <Row style={{ gap: 6 }}>
      <T muted small>{label}</T>
      <Icon name="plus.circle" glyph="+" color={c.accent} size={20} />
    </Row>
  );
}
