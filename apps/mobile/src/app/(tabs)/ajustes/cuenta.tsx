import { ListInput, ListRow, ListSection } from "../../../components/list";
import { ErrorText, Loading, Screen } from "../../../components/ui";
import { useProfile } from "../../../lib/profile";

export default function Cuenta() {
  const { me, save } = useProfile();
  if (me.isPending) return <Loading />;
  const u = me.data;
  if (!u) return <Screen><ErrorText error={me.error} /></Screen>;
  return (
    <Screen>
      <ListSection title="Perfil">
        <ListInput label="Nombre" value={u.name} onCommit={(t) => t && save({ name: t })} />
        <ListRow label="Correo electrónico" value={u.email} />
        <ListRow label="Zona horaria" value={u.timeZone} />
      </ListSection>
      <ListSection title="Ajustes" footer="Las fechas del calendario usan tu zona horaria. El correo y la contraseña se cambian en la web.">
        <ListRow label="Unidades" value="Métrica" />
      </ListSection>
    </Screen>
  );
}
