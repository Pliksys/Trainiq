import { router, useLocalSearchParams } from "expo-router";
import { MonthPicker } from "../../components/MonthPicker";
import { Card, Screen } from "../../components/ui";
import { pickDate } from "../../lib/nutrition";

/** Calendario del diario: al tocar un día se abre. */
export default function NutritionDate() {
  const { date, today } = useLocalSearchParams<{ date: string; today: string }>();
  return (
    <Screen>
      <Card>
        <MonthPicker
          value={date}
          today={today}
          onChange={(d) => {
            pickDate(d);
            router.back();
          }}
        />
      </Card>
    </Screen>
  );
}
