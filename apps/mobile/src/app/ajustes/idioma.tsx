import { LOCALE_LABELS, LOCALES } from "@trainiq/core";
import { SceneScreen } from "../../components/home/Terrain";
import { Icon } from "../../components/Icon";
import { ListRow, ListSection } from "../../components/list";
import { Loading, Screen } from "../../components/ui";
import { useProfile } from "../../lib/profile";
import { useColors } from "../../lib/theme";

/** Idioma de la app. De momento solo español: el apartado queda listo para añadir más. */
export default function Idioma() {
  const c = useColors();
  const { me, save } = useProfile();
  if (me.isPending) return <Loading />;
  const current = me.data?.locale ?? "es";
  return (
    <SceneScreen>
      <ListSection footer="Más idiomas, próximamente.">
        {LOCALES.map((l) => (
          <ListRow
            key={l}
            label={LOCALE_LABELS[l]}
            chevron={false}
            right={l === current ? <Icon name="checkmark" color={c.accent} size={18} glyph="✓" /> : undefined}
            onPress={() => l !== current && save({ locale: l })}
          />
        ))}
      </ListSection>
    </SceneScreen>
  );
}
