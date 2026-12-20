import { videoEmbed } from "@trainiq/core";
import { useState } from "react";
import { Modal } from "./ui";
import { Icon } from "./Icon";

const SOURCE: Record<string, string> = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", link: "el enlace" };

/**
 * Vídeo incrustado (YouTube, TikTok, Instagram) con enlace a la web de origen; si no se
 * puede incrustar, solo el enlace.
 */
export function VideoEmbed({ url }: { url: string }) {
  const v = videoEmbed(url);
  const vertical = v.source === "tiktok" || v.source === "instagram";
  return (
    <div className="stack" style={{ gap: 6 }}>
      {v.embedUrl && (
        <div className={`video ${vertical ? "vertical" : ""}`}>
          <iframe
            src={v.embedUrl}
            title="Vídeo"
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      )}
      <a href={url} target="_blank" rel="noreferrer" className="small">
        Abrir en {SOURCE[v.source]} <Icon name="external" />
      </a>
    </div>
  );
}

/** Botón «▶ Vídeo» que abre el vídeo en una ventana. */
export function VideoButton({ url, title }: { url: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ghost small video-btn" onClick={() => setOpen(true)} title={`Vídeo de ${title}`}>
        ▶ Vídeo
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)} narrow>
          <VideoEmbed url={url} />
        </Modal>
      )}
    </>
  );
}
