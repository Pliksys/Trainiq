# Correo diario

Cada atleta puede pedir que le llegue por correo el entreno del día (Configuración › Avisos,
en la web y en la app): hora, dirección (vacía = la de la cuenta) y si se incluye un resumen
de lo de ayer. El correo lleva cada sesión con sus pasos y objetivos en valores absolutos
(vatios, ritmo, pulso según los umbrales del atleta), las repeticiones como `N × (…)`, las
series de fuerza, las notas del día y un enlace a Trainiq.

## Cómo funciona

- `apps/api/src/services/email.ts`: `buildDailyEmail` monta el asunto, el texto y el HTML;
  `EmailService` guarda las preferencias (tabla `email_daily`) y envía por SMTP con
  `nodemailer`.
- Un temporizador mira cada minuto qué atletas tienen la hora cumplida en su zona horaria y
  aún no han recibido el de hoy (`last_sent_on`). Si el servidor estuvo parado, lo envía al
  arrancar siempre que no hayan pasado más de 3 h desde la hora elegida.
- API: `GET`/`PUT /api/email-daily` y `POST /api/email-daily/test` (envía uno de prueba).
  Sin SMTP configurado, el estado responde `available: false` y las pantallas lo indican.
- Si hay entreno de fuera y el atleta tiene localidad, lleva el tiempo del día (Open-Meteo) con
  sus consejos; los entrenos de más de 90' llevan el resumen del avituallamiento propuesto.

## Configuración

| Variable | Uso |
| --- | --- |
| `TRAINIQ_SMTP_HOST` | Servidor SMTP. Sin ella, el correo está desactivado. |
| `TRAINIQ_SMTP_PORT` | Puerto (465 = TLS directo, por defecto). |
| `TRAINIQ_SMTP_USER` | Usuario SMTP. |
| `TRAINIQ_SMTP_PASSWORD` | Contraseña o clave de la API (Secret, nunca en git). |
| `TRAINIQ_MAIL_FROM` | Remitente, por defecto `Trainiq <entrenos@pliksys.com>`. |

En Pliksys se usa [Resend](https://resend.com) con el dominio `pliksys.com` (DNS en
Cloudflare). El chart `trainiq` de `Pliksys/helm` tiene los valores `mail.*` y lee la clave
del ítem `trainiq-smtp` (campo `credential`) de 1Password.

### Alta del dominio en Resend

1. Crear la cuenta en resend.com y añadir el dominio `pliksys.com` (región `eu-west-1`).
2. En Cloudflare → DNS, crear los registros que muestra Resend, **sin proxy** (nube gris):
   el TXT `resend._domainkey` (DKIM), el MX `send` y el TXT `send` (SPF).
3. Opcional pero recomendable: TXT `_dmarc` con `v=DMARC1; p=none;`.
4. Pulsar *Verify* en Resend y esperar a que el dominio quede *Verified*.
5. API Keys → crear una con permiso *Sending access* (solo `pliksys.com`).
6. Guardarla en 1Password, bóveda `kubernetes`, como ítem **`trainiq-smtp`** de tipo
   *Credencial de API*, con la clave en el campo **`credential`**.

SMTP de Resend: host `smtp.resend.com`, puerto 465, usuario `resend` y la clave como contraseña.
