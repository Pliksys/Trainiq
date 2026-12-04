import { formatDuration, formatPace, parsePace } from "@trainiq/core";
import { useEffect, useState } from "react";

/** "1:05:00", "45:00" o "45" (minutos) -> segundos. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 60);
  const parts = t.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Campo de texto que se valida al salir (duraciones y ritmos). */
function TextValueInput({
  value,
  format,
  parse,
  onChange,
  placeholder,
  width = 80,
}: {
  value: number | null | undefined;
  format: (v: number) => string;
  parse: (s: string) => number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  width?: number;
}) {
  const [text, setText] = useState(value != null ? format(value) : "");
  useEffect(() => setText(value != null ? format(value) : ""), [value, format]);
  return (
    <input
      style={{ width }}
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = parse(text);
        onChange(v);
        setText(v != null ? format(v) : "");
      }}
    />
  );
}

export function DurationInput(props: { value: number | null | undefined; onChange: (v: number | null) => void; width?: number }) {
  return <TextValueInput {...props} format={formatDuration} parse={parseDuration} placeholder="mm:ss" />;
}

export function PaceInput(props: { value: number | null | undefined; onChange: (v: number | null) => void; width?: number }) {
  return <TextValueInput {...props} format={formatPace} parse={parsePace} placeholder="m:ss" />;
}

export function NumberInput({
  value,
  onChange,
  step = 1,
  min = 0,
  width = 80,
  placeholder,
}: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  step?: number;
  min?: number;
  width?: number;
  placeholder?: string;
}) {
  return (
    <input
      type="number"
      style={{ width }}
      step={step}
      min={min}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}
