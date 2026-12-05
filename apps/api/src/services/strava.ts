import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { stravaConnections } from "../db/schema.js";
import { HttpError } from "../errors.js";
import type { Ctx } from "./context.js";

/**
 * Strava como aviso: cuando Garmin sube una actividad a Strava, Strava avisa al instante
 * (webhook) y Trainiq sincroniza Garmin en ese momento. De Strava solo se guarda qué
 * atleta es cada usuario: ni actividades ni tokens (los datos siguen viniendo del .fit
 * original de Garmin).
 */

const STRAVA = "https://www.strava.com";
/** activity:read_all para que también avisen las actividades privadas. */
export const STRAVA_SCOPE = "activity:read_all";

export interface StravaOptions {
  clientId: string;
  clientSecret: string;
  /** Token con el que Strava valida la suscripción del webhook (GET hub.verify_token). */
  verifyToken: string;
  /**
   * Clave del `state` de OAuth (HMAC). No es un JWT a propósito: el `state` pasa por
   * Strava y por la barra de direcciones, y un JWT de la app valdría como sesión.
   */
  stateSecret: string;
  /** Llamado al llegar una actividad nueva de un usuario conectado. */
  onActivity: (userId: string) => void;
  fetch?: typeof fetch;
}

/** Evento del webhook de Strava (https://developers.strava.com/docs/webhooks/). */
export interface StravaEvent {
  object_type: "activity" | "athlete";
  object_id: number;
  aspect_type: "create" | "update" | "delete";
  owner_id: number;
  subscription_id: number;
  event_time: number;
  updates?: Record<string, string>;
}

export class StravaService {
  constructor(private readonly opts: StravaOptions) {}

  private get fetch() {
    return this.opts.fetch ?? fetch;
  }

  /** `state` firmado: usuario, si vuelve a la app de iOS y caducidad (15 min). */
  signState(userId: string, app: boolean, now = Date.now()): string {
    const payload = Buffer.from(JSON.stringify({ u: userId, a: app ? 1 : 0, e: now + 15 * 60_000 })).toString("base64url");
    return `${payload}.${this.mac(payload)}`;
  }

  verifyState(state: string, now = Date.now()): { userId: string; app: boolean } | null {
    const [payload, mac] = state.split(".");
    if (!payload || !mac || mac.length !== 43) return null;
    if (!timingSafeEqual(Buffer.from(mac), Buffer.from(this.mac(payload)))) return null;
    try {
      const v = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; a: number; e: number };
      return typeof v.u === "string" && v.e > now ? { userId: v.u, app: v.a === 1 } : null;
    } catch {
      return null;
    }
  }

  private mac(payload: string) {
    return createHmac("sha256", this.opts.stateSecret).update(`strava-state:${payload}`).digest("base64url");
  }

  /** URL de autorización de Strava. */
  authorizeUrl(redirectUri: string, state: string): string {
    const q = new URLSearchParams({
      client_id: this.opts.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      approval_prompt: "auto",
      scope: STRAVA_SCOPE,
      state,
    });
    return `${STRAVA}/oauth/authorize?${q}`;
  }

  /** Canjea el código de la vuelta de Strava y guarda el atleta (sin guardar los tokens). */
  async connect(db: Db, userId: string, code: string, grantedScope: string): Promise<void> {
    if (!grantedScope.split(",").some((s) => s === "activity:read" || s === "activity:read_all")) {
      throw new HttpError(400, "Hay que permitir que Trainiq vea tus actividades de Strava (solo para enterarse de las nuevas)");
    }
    const res = await this.fetch(`${STRAVA}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_id: this.opts.clientId, client_secret: this.opts.clientSecret, code, grant_type: "authorization_code" }),
    });
    if (!res.ok) throw new HttpError(502, `Strava no aceptó la autorización (${res.status})`);
    const data = (await res.json()) as { athlete?: { id?: number; firstname?: string; lastname?: string } };
    const id = data.athlete?.id;
    if (!id) throw new HttpError(502, "Strava no devolvió el atleta");
    const athleteName = [data.athlete?.firstname, data.athlete?.lastname].filter(Boolean).join(" ") || null;
    // Un atleta de Strava solo puede avisar a un usuario de Trainiq.
    await db.delete(stravaConnections).where(eq(stravaConnections.athleteId, String(id)));
    await db
      .insert(stravaConnections)
      .values({ userId, athleteId: String(id), athleteName })
      .onConflictDoUpdate({ target: stravaConnections.userId, set: { athleteId: String(id), athleteName, connectedAt: new Date(), lastEventAt: null } });
  }

  async status(ctx: Ctx) {
    const [c] = await ctx.db.select().from(stravaConnections).where(eq(stravaConnections.userId, ctx.userId));
    if (!c) return { available: true as const, connected: false as const };
    return { available: true as const, connected: true as const, athleteName: c.athleteName, connectedAt: c.connectedAt.toISOString(), lastEventAt: c.lastEventAt?.toISOString() ?? null };
  }

  /** Deja de escuchar sus avisos. (El permiso se quita del todo en Strava → Ajustes → Mis aplicaciones.) */
  async disconnect(ctx: Ctx) {
    await ctx.db.delete(stravaConnections).where(eq(stravaConnections.userId, ctx.userId));
  }

  /** Validación de la suscripción: Strava manda hub.challenge y espera que se devuelva. */
  verifyChallenge(query: Record<string, unknown>): { "hub.challenge": string } | null {
    if (query["hub.mode"] !== "subscribe" || query["hub.verify_token"] !== this.opts.verifyToken) return null;
    const challenge = query["hub.challenge"];
    return typeof challenge === "string" ? { "hub.challenge": challenge } : null;
  }

  /** Evento del webhook: actividad nueva → sincronizar Garmin; permiso retirado → olvidar. */
  async handleEvent(db: Db, e: StravaEvent): Promise<void> {
    const athleteId = String(e.owner_id);
    const [c] = await db.select().from(stravaConnections).where(eq(stravaConnections.athleteId, athleteId));
    if (!c) return;
    if (e.object_type === "athlete" && e.updates?.authorized === "false") {
      await db.delete(stravaConnections).where(eq(stravaConnections.athleteId, athleteId));
      return;
    }
    if (e.object_type === "activity" && e.aspect_type === "create") {
      await db.update(stravaConnections).set({ lastEventAt: new Date() }).where(eq(stravaConnections.athleteId, athleteId));
      this.opts.onActivity(c.userId);
    }
  }

  /**
   * Crea la suscripción del webhook si no existe (una por aplicación de Strava). Strava la
   * valida al momento llamando a `callbackUrl`, así que el servidor ya debe estar escuchando.
   */
  async ensureSubscription(callbackUrl: string): Promise<"existente" | "creada"> {
    const auth = new URLSearchParams({ client_id: this.opts.clientId, client_secret: this.opts.clientSecret });
    const list = await this.fetch(`${STRAVA}/api/v3/push_subscriptions?${auth}`);
    if (!list.ok) throw new Error(`Strava: no se pudo leer la suscripción (${list.status})`);
    const subs = (await list.json()) as { id: number; callback_url: string }[];
    if (subs.some((s) => s.callback_url === callbackUrl)) return "existente";
    for (const s of subs) await this.fetch(`${STRAVA}/api/v3/push_subscriptions/${s.id}?${auth}`, { method: "DELETE" });
    const body = new URLSearchParams({ client_id: this.opts.clientId, client_secret: this.opts.clientSecret, callback_url: callbackUrl, verify_token: this.opts.verifyToken });
    const res = await this.fetch(`${STRAVA}/api/v3/push_subscriptions`, { method: "POST", body });
    if (!res.ok) throw new Error(`Strava: no se pudo crear la suscripción (${res.status}: ${(await res.text()).slice(0, 200)})`);
    return "creada";
  }
}
