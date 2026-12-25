import type Anthropic from "@anthropic-ai/sdk";
import { AI_KNOWN_MODELS, aiModelVersion, type AiLine } from "@trainiq/core";

/**
 * Último modelo de cada familia, preguntado a la API de Anthropic (gratis) con la clave que se
 * usa: cuando sale uno nuevo, Trainiq lo empieza a usar solo. Si no se puede preguntar, valen
 * los conocidos (`AI_KNOWN_MODELS`).
 */

export type ListModelsFn = () => Promise<Anthropic.ModelInfo[]>;

const REFRESH_MS = 12 * 3600_000;
const RETRY_MS = 10 * 60_000;

const newestFirst = (a: string, b: string) => {
  const [x, y] = [aiModelVersion(a)!, aiModelVersion(b)!];
  return y[0] - x[0] || y[1] - x[1];
};

/** ¿Sirve para Atleta IA? Necesita salida estructurada y esfuerzo. */
const usable = (m: Anthropic.ModelInfo) =>
  m.lifecycle !== "retired" && aiModelVersion(m.id) !== null && m.capabilities?.structured_outputs?.supported !== false && m.capabilities?.effort?.supported !== false;

export class ModelCatalog {
  private models: Anthropic.ModelInfo[] = [];
  private next = 0;
  private loading: Promise<void> | null = null;
  /** Modelos que la API ha rechazado con esta clave; se vuelven a probar al refrescar. */
  private readonly rejected = new Set<string>();

  constructor(
    private readonly list: ListModelsFn | null,
    private readonly log?: (msg: string) => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** Modelos de la familia por orden de preferencia: el último y, de reserva, el anterior. */
  async candidates(line: AiLine): Promise<string[]> {
    await this.refresh();
    const found = this.models.filter((m) => m.line === line && usable(m)).map((m) => m.id).sort(newestFirst);
    const all = found.length ? found : [...AI_KNOWN_MODELS[line]];
    const ok = all.filter((id) => !this.rejected.has(id));
    return (ok.length ? ok : all).slice(0, 2);
  }

  reject(id: string) {
    this.rejected.add(id);
  }

  private async refresh() {
    if (!this.list || this.now() < this.next) return;
    this.loading ??= this.list()
      .then((models) => {
        this.models = models;
        this.rejected.clear();
        this.next = this.now() + REFRESH_MS;
      })
      .catch((e: unknown) => {
        this.log?.(`IA: no se pudieron consultar los modelos: ${e instanceof Error ? e.message : String(e)}`);
        this.next = this.now() + RETRY_MS;
      })
      .finally(() => (this.loading = null));
    await this.loading;
  }
}
