import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** Lista agrupada (Ajustes), como en la app: cabecera, filas con valor a la derecha y pie. */
export function ListGroup(props: { title?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section>
      {props.title != null && (typeof props.title === "string" ? <h3 className="list-title">{props.title}</h3> : props.title)}
      <div className="list-group">{props.children}</div>
      {props.footer && <p className="list-footer">{props.footer}</p>}
    </section>
  );
}

export function ListRow(props: {
  label: ReactNode;
  value?: ReactNode;
  left?: ReactNode;
  onClick?: () => void;
  tone?: "accent" | "danger";
}) {
  const body = (
    <>
      {props.left}
      <span className="label">{props.label}</span>
      <span className="value">{props.value}</span>
      {props.onClick && !props.tone && <Icon name="right" className="chev" />}
    </>
  );
  const cls = `list-row${props.tone ? ` ${props.tone}` : ""}`;
  return props.onClick ? (
    <button type="button" className={cls} onClick={props.onClick}>{body}</button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Fila con un campo editable a la derecha (el valor se guarda con el botón del formulario). */
export function ListField(props: { label: string; suffix?: string; children: ReactNode }) {
  return (
    <label className="list-row">
      <span className="label">{props.label}</span>
      <span className="value">{props.children}</span>
      {props.suffix && <span className="muted">{props.suffix}</span>}
    </label>
  );
}
