# Admin e invitaciones

Trainiq es una plataforma cerrada: solo se crea cuenta con una invitación del admin.
`TRAINIQ_ALLOW_SIGNUP=true` sigue abriendo el registro a cualquiera, pero en producción
está a `false`.

## Rol de admin

- Columna `users.role` (`athlete` | `admin`). La migración `0031` hace admin al primer usuario
  de la base de datos; en una instalación nueva lo es quien crea la primera cuenta (y el demo
  de `seed:demo`).
- El admin ve **Admin** en el menú del perfil (web: dock; app: pestaña Perfil).
- Todo `/api/admin/*` comprueba el rol en el servidor (`requireAdmin`). El admin no puede
  quitarse el rol ni borrar su propia cuenta, para que siempre quede uno.

## Invitaciones

- `POST /api/admin/invitations` con `email`, `name`, `message` y `send` (correo o solo enlace).
  Una invitación nueva para un correo anula las pendientes de ese correo.
- Enlace: `/invitacion/<id>.<firma>`. La firma es un HMAC del id con un secreto derivado de
  `TRAINIQ_JWT_SECRET`, así que no se guarda ningún token y el admin puede volver a copiar el
  enlace. Caduca a los 14 días y sirve una vez (`POST /api/auth/register` con `invite`, que
  marca la invitación de forma atómica y crea la cuenta con el correo de la invitación).
- El correo sale por el mismo SMTP que el correo diario (`docs/correo.md`). Sin SMTP, se crea
  el enlace y se comparte a mano.

## Usuarios

- Lista con rol, alta, último acceso (`users.last_seen_at`, se apunta como mucho cada 5 min),
  conexiones y número de actividades.
- Hacer o quitar admin, enlace para cambiar la contraseña (`/contrasena/<id>.<firma>`, 3 días,
  un uso, anula los anteriores) y borrar la cuenta (pide escribir su correo; borra en cascada).

## Sistema

Estado del registro, del correo, versión y recuentos. Es el sitio para lo que se vaya añadiendo.
