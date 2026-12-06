import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { MonthPicker } from "../components/MonthPicker";
import { Button, Card, Screen } from "../components/ui";
import { calendarGoTo } from "../lib/calendarNav";
import { fmt } from "../lib/format";

/** «Ir a fecha» del calendario. */
export default function CalendarGoTo() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const [target, setTarget] = useState(date);
  return (
    <Screen>
      <Card>
        <MonthPicker value={target} onChange={setTarget} />
      </Card>
      <Button
        title={`Ir al ${fmt.dayLong(target)}`}
        onPress={() => {
          calendarGoTo(target);
          router.back();
        }}
      />
    </Screen>
  );
}
