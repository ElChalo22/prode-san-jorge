import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { supabase } from "../../lib/supabase";
import { darkColors, lightColors } from "../../theme/colors";

type RegisteredUser = {
  id: string;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  username: string | null;
  email: string | null;
  club: string | null;
  identity_status: string | null;
  prode_count: number;
  birth_date: string | null;
  role: string;
  created_at: string;
  updated_at: string;
  onboarding_completed: boolean;
  referral_code: string | null;
  avatar_url: string | null;
};

const pageSize = 50;
const verification: Record<string, string> = {
  approved: "Verificada",
  pending: "Pendiente",
  rejected: "Rechazada",
};
const formatDate = (value: string) => new Date(value).toLocaleDateString("es-AR");
const userLabel = (user: RegisteredUser) =>
  user.username ? "@" + user.username : user.full_name || user.email || "Usuario sin nombre";
const alphabetically = (a: RegisteredUser, b: RegisteredUser) =>
  userLabel(a).replace(/^@/, "").localeCompare(userLabel(b).replace(/^@/, ""), "es-AR", { sensitivity: "base" });

export default function RegisteredUsersPanel() {
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [retry, setRetry] = useState(0);
  const [users, setUsers] = useState<RegisteredUser[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const accounts = new Map<string, RegisteredUser>();
      for (let offset = 0; active; offset += pageSize) {
        const { data, error: requestError } = await supabase.rpc("admin_registered_users", { page_offset: offset });
        if (!active) return;
        if (requestError) {
          setError(true);
          setLoading(false);
          return;
        }
        const page = (data ?? []) as RegisteredUser[];
        for (const user of page.slice(0, pageSize)) accounts.set(user.id, user);
        if (page.length <= pageSize) break;
      }
      setUsers([...accounts.values()].sort(alphabetically));
      setError(false);
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [retry]);

  const completed = users.filter((user) => user.onboarding_completed);
  const incomplete = users.filter((user) => !user.onboarding_completed);
  const renderUser = (user: RegisteredUser) => {
    const expanded = expandedId === user.id;
    const name = user.full_name || [user.first_name, user.last_name].filter(Boolean).join(" ") || "Sin nombre";
    const details = [
      ["Nombre", name],
      ["Usuario", user.username ? "@" + user.username : "—"],
      ["Mail", user.email ?? "—"],
      ["Club", user.club ?? "—"],
      ["Identidad", verification[user.identity_status ?? ""] ?? "Sin verificar"],
      ["Prodes con jugadas confirmadas", user.prode_count],
      ["Nacimiento", user.birth_date?.split("-").reverse().join("/") ?? "—"],
      ["Rol", user.role],
      ["Alta", formatDate(user.created_at)],
      ["Última actualización", formatDate(user.updated_at)],
      ["Registro completo", user.onboarding_completed ? "Sí" : "No"],
      ["Código de referido", user.referral_code ?? "—"],
      ["ID", user.id],
    ];
    return <View key={user.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => setExpandedId(expanded ? null : user.id)} style={[styles.row, styles.cardButton]}>
        <Text style={[styles.name, { color: colors.text.primary }]}>{userLabel(user)}</Text>
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={colors.text.secondary} />
      </Pressable>
      {expanded && <View style={styles.details}>
        {user.avatar_url && <Image source={{ uri: user.avatar_url }} style={styles.avatar} />}
        {details.map(([label, value]) => <Text key={label} selectable style={{ color: colors.text.secondary }}>
          <Text style={{ fontWeight: "700", color: colors.text.primary }}>{label} </Text>{value}
        </Text>)}
      </View>}
    </View>;
  };

  return <View style={styles.panel}>
    <View style={[styles.row, styles.header]}>
      <Text style={[styles.title, { color: colors.text.primary }]}>Usuarios registrados</Text>
      {!loading && !error && <Text accessibilityLabel={`${completed.length} registros completos`}
        style={[styles.title, { color: colors.text.primary }]}>{completed.length}</Text>}
    </View>
    {loading ? <ActivityIndicator accessibilityLabel="Cargando usuarios" color={colors.primary} /> : error ? <>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>No se pudieron cargar los usuarios.</Text>
      <Pressable accessibilityRole="button" onPress={() => { setLoading(true); setRetry(retry + 1); }}>
        <Text style={{ color: colors.primary }}>Reintentar</Text>
      </Pressable>
    </> : <>
      {completed.length === 0 && <Text style={{ color: colors.text.secondary }}>No hay registros completos.</Text>}
      {completed.map(renderUser)}
      {incomplete.length > 0 && <>
        <Text style={[styles.section, { color: colors.text.primary }]}>Usuarios que no completaron el registro</Text>
        {incomplete.map(renderUser)}
      </>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  title: { fontSize: 22, fontWeight: "900" },
  header: { justifyContent: "space-between" },
  section: { fontSize: 17, fontWeight: "800", marginTop: 10 },
  card: { borderWidth: 1, borderRadius: 14 },
  cardButton: { padding: 14 },
  details: { paddingHorizontal: 14, paddingBottom: 14, gap: 5 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 36, height: 36, borderRadius: 18 },
  name: { flex: 1, fontSize: 17, fontWeight: "800" },
});
