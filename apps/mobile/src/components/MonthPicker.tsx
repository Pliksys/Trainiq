import { addDays, startOfWeek } from "@trainiq/core";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { capitalize, fmt } from "../lib/format";
import { useColors } from "../lib/theme";
import { T } from "./ui";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

function shiftMonth(m: string, n: number) {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 10);
}

/** Selector de día en cuadrícula de mes (copiar o mover un entreno). */
export function MonthPicker({ value, onChange, today }: { value: string; onChange: (d: string) => void; today?: string }) {
  const c = useColors();
  const [month, setMonth] = useState(`${value.slice(0, 7)}-01`);
  const first = startOfWeek(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const weeks = days.filter((_, i) => i < 35 || days[35]!.slice(0, 7) === month.slice(0, 7));
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Pressable onPress={() => setMonth((m) => shiftMonth(m, -1))} hitSlop={10}>
          <T style={{ fontSize: 24, color: c.accent }}>‹</T>
        </Pressable>
        <T bold style={{ fontSize: 17 }}>{capitalize(fmt.month(month))}</T>
        <Pressable onPress={() => setMonth((m) => shiftMonth(m, 1))} hitSlop={10}>
          <T style={{ fontSize: 24, color: c.accent }}>›</T>
        </Pressable>
      </View>
      <View style={styles.grid}>
        {WEEKDAYS.map((d) => (
          <View key={d} style={styles.cell}>
            <T muted small>{d}</T>
          </View>
        ))}
        {weeks.map((d) => {
          const sel = d === value;
          const inMonth = d.slice(0, 7) === month.slice(0, 7);
          return (
            <Pressable key={d} style={styles.cell} onPress={() => onChange(d)}>
              <View style={[styles.num, sel && { backgroundColor: c.accentFill }]}>
                <T style={{ color: sel ? c.onAccent : d === today ? c.accent : c.text, opacity: inMonth ? 1 : 0.4, fontWeight: sel || d === today ? "700" : "400" }}>
                  {Number(d.slice(8))}
                </T>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { width: `${100 / 7}%`, alignItems: "center", paddingVertical: 4 },
  num: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
});
