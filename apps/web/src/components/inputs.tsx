import { formatDuration, formatPace, readNumField } from "@trainiq/core";
import { useEffect, useRef, useState } from "react";

/**
 * Campo de texto para duraciones y ritmos: se lee al salir o con Intro. Lo que no se entiende se
 * queda escrito y marcado, no cambia el valor y no deja guardar el formulario.
 */
function TextValueInput({
  value,
  mode,
  onChange,
  placeholder,
  width = 80,
}: {
  value: number | null | undefined;
  mode: "duration" | "pace";
  onChange: (v: number | null) => void;
  placeholder?: string;
  width?: number;
}) {
  const format = mode === "pace" ? formatPace : formatDuration;
  const shown = value != null ? format(value) : "";
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(shown);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(shown);
    setBad(false);
  }, [shown]);
  const hint = mode === "pace" ? "Escribe el ritmo como 4:30." : "Escribe la duración como 45, 45:00 o 1:05:00.";
  useEffect(() => input.current?.setCustomValidity(bad ? hint : ""), [bad, hint]);
  const commit = () => {
    const v = readNumField(text, mode);
    setBad(v === undefined);
    if (v === undefined) return;
    // Sin cambios no se avisa: el formato puede redondear lo que había.
    if (text !== shown) onChange(v);
    setText(v != null ? format(v) : "");
  };
  return (
    <input
      ref={input}
      style={{ width }}
      value={text}
      placeholder={placeholder}
      aria-invalid={bad || undefined}
      title={bad ? hint : undefined}
      onChange={(e) => {
        setText(e.target.value);
        setBad(false);
      }}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}

export function DurationInput(props: { value: number | null | undefined; onChange: (v: number | null) => void; width?: number }) {
  return <TextValueInput {...props} mode="duration" placeholder="mm:ss" />;
}

export function PaceInput(props: { value: number | null | undefined; onChange: (v: number | null) => void; width?: number }) {
  return <TextValueInput {...props} mode="pace" placeholder="m:ss" />;
}

export function NumberInput({
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  width = 80,
  placeholder,
}: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  step?: number;
  min?: number;
  max?: number;
  width?: number;
  placeholder?: string;
}) {
  return (
    <input
      type="number"
      style={{ width }}
      step={step}
      min={min}
      max={max}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
