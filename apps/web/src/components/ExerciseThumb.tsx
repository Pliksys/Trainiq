import type { Exercise } from "@trainiq/client";
import { useState } from "react";

/**
 * Miniatura del ejercicio. Con dos imágenes (inicio y final del movimiento) se alternan como
 * un GIF; sin imágenes, la inicial del ejercicio.
 */
export function ExerciseThumb({ exercise, name, size = 44, onClick }: { exercise?: Pick<Exercise, "images" | "name" | "movekit"> | null; name?: string; size?: number; onClick?: () => void }) {
  const [broken, setBroken] = useState(false);
  const imgs = broken ? [] : exercise?.images.length ? exercise.images : exercise?.movekit ? [exercise.movekit.posterUrl] : [];
  const label = exercise?.name ?? name ?? "?";
  const style = { width: size, height: size };
  const body = imgs.length ? (
    <span className={`ex-thumb${imgs.length > 1 ? " anim" : ""}`} style={style}>
      <img src={imgs[0]} alt="" loading="lazy" onError={() => setBroken(true)} />
      {imgs[1] && <img src={imgs[1]} alt="" loading="lazy" className="b" />}
    </span>
  ) : (
    <span className="ex-thumb empty" style={{ ...style, fontSize: size * 0.42 }}>{label.trim()[0]?.toUpperCase() ?? "?"}</span>
  );
  if (!onClick) return body;
  return (
    <button type="button" className="ex-thumb-btn" onClick={onClick} title={`Ver ${label}`} aria-label={`Ver ${label}`}>
      {body}
    </button>
  );
}
