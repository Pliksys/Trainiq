import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fmt } from "./ui";

interface PmcPoint {
  date: string;
  tss: number;
  ctl: number;
  atl: number;
  tsb: number;
  projected: boolean;
}

/** Gráfico de rendimiento (CTL, ATL, TSB y TSS), con lo proyectado en discontinua y eventos. */
export function PmcChart({ data, height = 300, events = [] }: { data: { today: string; pmc: PmcPoint[] }; height?: number; events?: { date: string; name: string }[] }) {
  const rows = data.pmc.map((p) => ({
    ...p,
    label: fmt.date(p.date, { day: "numeric", month: "short" }),
    ctlPast: p.projected ? null : p.ctl,
    ctlFuture: p.projected || p.date === data.today ? p.ctl : null,
    atlPast: p.projected ? null : p.atl,
    atlFuture: p.projected || p.date === data.today ? p.atl : null,
  }));
  const todayLabel = fmt.date(data.today, { day: "numeric", month: "short" });
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={rows} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={36} />
        <YAxis yAxisId="load" tick={{ fontSize: 11 }} />
        <YAxis yAxisId="tsb" orientation="right" tick={{ fontSize: 11 }} />
        <Tooltip formatter={(v) => (typeof v === "number" ? v.toFixed(0) : v)} />
        <Legend />
        <Bar isAnimationActive={false} yAxisId="load" dataKey="tss" name="TSS" fill="var(--border-strong)" barSize={3} />
        <Area isAnimationActive={false} yAxisId="tsb" dataKey="tsb" name="Forma (TSB)" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.18} dot={false} />
        <Line isAnimationActive={false} yAxisId="load" dataKey="ctlPast" name="Fitness (CTL)" stroke="var(--accent-strong)" strokeWidth={2.5} dot={false} connectNulls={false} />
        <Line isAnimationActive={false} yAxisId="load" dataKey="ctlFuture" name="CTL previsto" stroke="var(--accent-strong)" strokeDasharray="5 4" dot={false} legendType="none" />
        <Line isAnimationActive={false} yAxisId="load" dataKey="atlPast" name="Fatiga (ATL)" stroke="#db2777" strokeWidth={1.5} dot={false} />
        <Line isAnimationActive={false} yAxisId="load" dataKey="atlFuture" name="ATL previsto" stroke="#db2777" strokeDasharray="5 4" dot={false} legendType="none" />
        <ReferenceLine yAxisId="load" x={todayLabel} stroke="#94a3b8" label={{ value: "Hoy", fontSize: 11, position: "top" }} />
        {events.map((e) => (
          <ReferenceLine key={e.date + e.name} yAxisId="load" x={fmt.date(e.date, { day: "numeric", month: "short" })} stroke="var(--ok)" strokeDasharray="3 3" label={{ value: e.name, fontSize: 11, fill: "var(--ok)", position: "insideTopRight" }} />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
