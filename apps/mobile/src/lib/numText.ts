import { readNumField, type NumFieldMode } from "@trainiq/core";
import { useEffect, useRef, useState } from "react";

/**
 * Texto de un campo numérico. El valor se aplica según se escribe: un botón de guardar no
 * quita el foco del campo, así que esperar a que termine la edición perdía lo escrito.
 * Mientras se escribe no se toca el texto; al salir se muestra el valor con su formato.
 */
export function useNumText(props: {
  value: number | null | undefined;
  mode: NumFieldMode;
  show: (v: number | null | undefined) => string;
  onChange: (v: number | null) => void;
  /** Al cambiar, se vuelve a mostrar el valor aunque el campo siga activo. */
  resetKey?: unknown;
  /** Deja a la vista lo no válido al salir, en vez de volver al valor anterior. */
  keepInvalid?: boolean;
}) {
  const shown = props.show(props.value);
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  const start = useRef<number | null>(props.value ?? null);
  const invalid = readNumField(text, props.mode) === undefined;

  useEffect(() => {
    if (!focused && !(props.keepInvalid && invalid)) setText(shown);
    // Solo al salir del campo o si cambia el valor desde fuera, no con cada letra.
  }, [shown, focused]);
  useEffect(() => setText(shown), [props.resetKey]);

  const onChangeText = (t: string) => {
    setText(t);
    const v = readNumField(t, props.mode);
    // Vacío o a medias: se vuelve al valor de partida, por si quien lo recibe no admite vacíos.
    if (v == null) props.onChange(start.current);
    if (v !== undefined) props.onChange(v);
  };
  const onFocus = () => {
    if (!invalid) start.current = props.value ?? null;
    setFocused(true);
  };
  return { text, invalid, input: { value: text, onChangeText, onFocus, onBlur: () => setFocused(false) } };
}
