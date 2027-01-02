import { Icon } from "../../components/Icon";
import { SceneScreen } from "../../components/home/Terrain";
import { ListRow, ListSection } from "../../components/list";
import { Screen } from "../../components/ui";
import { THEME_PREF_LABELS, setThemePref, useColors, useThemePref, type ThemePref } from "../../lib/theme";

const PREFS: ThemePref[] = ["system", "light", "dark"];

/** Modo claro u oscuro. «Sistema» sigue al iPhone. Se guarda en este dispositivo. */
export default function Apariencia() {
  const c = useColors();
  const current = useThemePref();
  return (
    <SceneScreen>
      <ListSection footer="Con «Sistema», Trainiq cambia entre claro y oscuro a la vez que el iPhone. La elección se guarda en este dispositivo.">
        {PREFS.map((p) => (
          <ListRow
            key={p}
            label={THEME_PREF_LABELS[p]}
            chevron={false}
            right={p === current ? <Icon name="checkmark" color={c.accent} size={18} glyph="✓" /> : undefined}
            onPress={() => p !== current && void setThemePref(p)}
          />
        ))}
      </ListSection>
    </SceneScreen>
  );
}
