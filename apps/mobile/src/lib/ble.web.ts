/** La app en el navegador (solo para capturas) no tiene Bluetooth: mismas funciones que `ble.ts`, sin hacer nada. */
export const bleAvailable = false;

export type FoundDevice = { id: string; name: string; rssi: number };

const none = () => Promise.reject(new Error("El pulsómetro solo se conecta desde la app del iPhone."));

export const scanHeartRate = (_seconds: number, _onFound: (d: FoundDevice) => void, _onEnd: () => void): Promise<() => void> => none();
export const listenScale = (_onData: (d: { id: string; name: string; bytes: number[] }) => void, _wanted: () => boolean): Promise<() => void> => none();
export const connectHeartRate = (_id: string, _onData: (bytes: number[]) => void, _onDrop: () => void): Promise<() => void> => none();
export const disconnectDevice = async (_id: string): Promise<void> => {};
export const readBattery = async (_id: string): Promise<number | null> => null;
