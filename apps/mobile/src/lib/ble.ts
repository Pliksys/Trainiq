import { BLE_BATTERY, BLE_HEART_RATE, MI_SCALE_SERVICE } from "@trainiq/core";
import type BleManagerModule from "react-native-ble-manager";
import type { Peripheral } from "react-native-ble-manager";

/**
 * Bluetooth LE para el pulsómetro (la misma librería que MapRide): buscar, conectar y
 * recibir el pulso; y para la báscula, que emite sus lecturas sin conectar. En web (`ble.web.ts`) o en Expo Go, que no llevan el módulo nativo,
 * `bleAvailable` es false. El estado y los reintentos van en `heartRate.ts`.
 */
type Ble = typeof BleManagerModule;

const ble: Ble | null = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("react-native-ble-manager") as { default: Ble }).default;
  } catch {
    return null;
  }
})();

export const bleAvailable = !!ble;

const full = (short: string) => `0000${short}-0000-1000-8000-00805f9b34fb`;
const HR = full(BLE_HEART_RATE.service);

export type FoundDevice = { id: string; name: string; rssi: number };

let started: Promise<void> | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Arranca el Bluetooth (la primera vez iOS pide permiso) y espera a saber si está encendido. */
async function ready(): Promise<Ble> {
  if (!ble) throw new Error("Esta versión de la app no tiene Bluetooth.");
  started ??= ble.start({ showAlert: false }).catch((e: unknown) => {
    started = null;
    throw e;
  });
  await started;
  // «unknown» mientras el permiso está en pantalla: conectar entonces no haría nada.
  for (let i = 0; i < 120; i++) {
    const s = String(await ble.checkState());
    if (s === "on") return ble;
    if (s === "off") throw new Error("El Bluetooth está apagado: enciéndelo en el Centro de control.");
    if (s === "unauthorized") throw new Error("Trainiq no tiene permiso de Bluetooth: actívalo en Ajustes › Apps › Trainiq.");
    if (s === "unsupported") throw new Error("Este dispositivo no tiene Bluetooth de bajo consumo.");
    await sleep(500);
  }
  throw new Error("El Bluetooth no responde. Prueba a apagarlo y encenderlo.");
}

/** Solo hay una búsqueda a la vez: la nueva para la que hubiera (pulsómetro o báscula). */
let stopCurrent: (() => Promise<void>) | null = null;

/** Busca pulsómetros durante `seconds`. Devuelve cómo parar; `onEnd` se llama siempre una vez. */
export async function scanHeartRate(seconds: number, onFound: (d: FoundDevice) => void, onEnd: () => void): Promise<() => void> {
  const m = await ready();
  await stopCurrent?.();
  const found = m.onDiscoverPeripheral((p: Peripheral) =>
    onFound({ id: p.id, name: p.name || p.advertising?.localName || "Pulsómetro", rssi: p.rssi }),
  );
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    found.remove();
    stopped.remove();
    onEnd();
  };
  const stopped = m.onStopScan(end);
  try {
    await m.scan({ serviceUUIDs: [HR], seconds, allowDuplicates: false });
  } catch (e) {
    end();
    throw e;
  }
  return () => void m.stopScan().catch(() => {}).finally(end);
}

/** iOS da «181b» y otras versiones el UUID entero. */
const isScaleService = (uuid: string) => uuid.toLowerCase() === MI_SCALE_SERVICE || uuid.toLowerCase() === full(MI_SCALE_SERVICE);

/**
 * Escucha las lecturas de la báscula hasta que se llame a lo devuelto. No se conecta: van en
 * el anuncio Bluetooth. Se busca sin filtrar por servicio porque iOS filtra por los servicios
 * que se anuncian, no por los datos de servicio, que es donde los pone la báscula.
 */
export async function listenScale(onData: (d: { id: string; name: string; bytes: number[] }) => void, wanted: () => boolean): Promise<() => void> {
  const m = await ready();
  // Mientras tanto se cerró la pantalla: no se le quita la búsqueda a otra.
  if (!wanted()) return () => {};
  await stopCurrent?.();
  const sub = m.onDiscoverPeripheral((p: Peripheral) => {
    for (const [uuid, data] of Object.entries(p.advertising?.serviceData ?? {})) {
      if (isScaleService(uuid) && data?.bytes) onData({ id: p.id, name: p.name || p.advertising?.localName || "Báscula Xiaomi", bytes: data.bytes });
    }
  });
  const stop = async () => {
    if (stopCurrent !== stop) return;
    stopCurrent = null;
    sub.remove();
    await m.stopScan().catch(() => {});
  };
  stopCurrent = stop;
  try {
    await m.scan({ serviceUUIDs: [], seconds: 0, allowDuplicates: true });
  } catch (e) {
    await stop();
    throw e;
  }
  return () => void stop();
}

/**
 * Conecta y se suscribe al pulso. En iOS espera lo que haga falta a que el pulsómetro
 * aparezca (también con la app en segundo plano). `onDrop` avisa si se cae la conexión.
 */
export async function connectHeartRate(id: string, onData: (bytes: number[]) => void, onDrop: () => void): Promise<() => void> {
  const m = await ready();
  await m.connect(id);
  const subs = [
    m.onDidUpdateValueForCharacteristic((e) => {
      const ch = e.characteristic.toLowerCase();
      if (e.peripheral === id && (ch === BLE_HEART_RATE.measurement || ch === full(BLE_HEART_RATE.measurement))) onData(e.value);
    }),
    m.onDisconnectPeripheral((e) => {
      if (e.peripheral !== id) return;
      off();
      onDrop();
    }),
  ];
  const off = () => subs.splice(0).forEach((s) => s.remove());
  try {
    await m.retrieveServices(id);
    await m.startNotification(id, HR, full(BLE_HEART_RATE.measurement));
  } catch (e) {
    off();
    throw e;
  }
  return off;
}

/** Corta la conexión (o la espera de una). */
export async function disconnectDevice(id: string): Promise<void> {
  if (!ble || !started) return;
  await ble.disconnect(id).catch(() => {});
}

/** Batería en %, si el pulsómetro la da. */
export async function readBattery(id: string): Promise<number | null> {
  try {
    const v = (await ble!.read(id, full(BLE_BATTERY.service), full(BLE_BATTERY.level)))[0];
    return v != null && v <= 100 ? v : null;
  } catch {
    return null;
  }
}
