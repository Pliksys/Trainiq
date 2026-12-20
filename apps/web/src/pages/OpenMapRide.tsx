import qrcode from "qrcode-generator";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router";
import { Icon } from "../components/Icon";

/** Enlace que abre el entreno en la app MapRide (ruta `trainiq-workout/[id]` de MapRide). */
export const mapRideAppUrl = (id: string) => `mapride://trainiq-workout/${encodeURIComponent(id)}`;

const isMobileDevice = () =>
  /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
  // iPadOS se presenta como Mac: se distingue por la pantalla táctil.
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * `/mapride/:id` (pública): en el iPhone o el iPad abre MapRide con ese entreno; en el
 * ordenador enseña un QR para abrirlo en el dispositivo del rodillo. No hace falta haber
 * entrado en Trainiq en ese navegador: MapRide usa su propia conexión con Trainiq.
 */
export function OpenMapRidePage() {
  const { id = "" } = useParams();
  const appUrl = mapRideAppUrl(id);
  const pageUrl = `${window.location.origin}/mapride/${encodeURIComponent(id)}`;
  const mobile = useMemo(isMobileDevice, []);
  const [tried, setTried] = useState(false);

  // En el móvil se intenta abrir la app nada más llegar; si sigue aquí al rato, no está instalada.
  useEffect(() => {
    if (!mobile) return;
    window.location.href = appUrl;
    const t = setTimeout(() => setTried(true), 2500);
    return () => clearTimeout(t);
  }, [mobile, appUrl]);

  const svg = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(pageUrl);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  }, [pageUrl]);

  return (
    <div className="login-wrap" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div className="card stack" style={{ maxWidth: 440, width: "100%", textAlign: "center", gap: 14 }}>
        <img src="/logo.png" alt="Trainiq" width={64} height={64} style={{ margin: "0 auto", borderRadius: 14 }} />
        <h1 style={{ margin: 0, fontSize: 22 }}>Abrir en MapRide</h1>
        {mobile ? (
          <>
            <p className="muted" style={{ margin: 0 }}>Se abre MapRide con este entreno, listo para rodarlo en ERG.</p>
            <a className="btn primary" href={appUrl} style={{ justifyContent: "center", padding: "12px 16px", fontWeight: 700 }}>
              ▶ Abrir en MapRide
            </a>
            {tried && (
              <p className="muted small" style={{ margin: 0 }}>
                ¿No se abre? Instala MapRide en este dispositivo (TestFlight) y vuelve a pulsar el botón. Si no habías conectado
                Trainiq en MapRide, te lo pedirá y después abrirá el entreno.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="muted" style={{ margin: 0 }}>Escanea el código con la cámara del iPad o el iPhone donde tengas MapRide:</p>
            <div
              aria-label="Código QR para abrir el entreno en MapRide"
              style={{ width: 240, height: 240, margin: "0 auto", background: "#fff", padding: 8, borderRadius: 12 }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <p className="muted small" style={{ margin: 0 }}>
              Se abrirá MapRide con el entreno. Si MapRide aún no está conectado con Trainiq, te pedirá permiso y luego lo abrirá.
            </p>
          </>
        )}
        <a className="small" href="/calendario"><Icon name="left" /> Volver a Trainiq</a>
      </div>
    </div>
  );
}
