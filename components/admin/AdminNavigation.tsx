import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { darkColors, lightColors } from "../../theme/colors";

export type AdminSection = "resumen" | "pagos" | "prodes" | "argentina" | "express" | "solicitudes" | "cuentas" | "presenciales" | "automaticos" | "equipo" | "correos" | "usuarios" | "eliminar-jugadas";
type MenuItem = { id: AdminSection; label: string; description: string; icon: keyof typeof Ionicons.glyphMap };
const groups: { title: string; items: MenuItem[] }[] = [
  { title: "EL JUEGO", items: [
    { id: "resumen", label: "Resumen", description: "Todo de un vistazo", icon: "grid-outline" },
    { id: "prodes", label: "Mis prodes", description: "Fechas, estados y ganadores", icon: "trophy-outline" },
    { id: "argentina", label: "Liga Argentina", description: "Configurá la próxima fecha", icon: "football-outline" },
    { id: "express", label: "Crear Express", description: "Una nueva oportunidad de jugar", icon: "flash-outline" },
    { id: "automaticos", label: "Añadir participantes", description: "Aporte en efectivo y jugadas automáticas", icon: "people-circle-outline" },
  ] },
  { title: "LA OPERACIÓN", items: [
    { id: "pagos", label: "Revisar jugadas", description: "Comprobantes y aprobaciones", icon: "receipt-outline" },
    { id: "solicitudes", label: "Solicitudes", description: "Verificaciones y consultas", icon: "chatbubbles-outline" },
    { id: "usuarios", label: "Usuarios", description: "Cuentas registradas y participación", icon: "person-circle-outline" },
    { id: "eliminar-jugadas", label: "Eliminar jugadas", description: "Retirá jugadas de usuarios", icon: "trash-outline" },
    { id: "presenciales", label: "Presenciales", description: "Jugadores y jugadas en papel", icon: "people-outline" },
    { id: "cuentas", label: "Cuentas de cobro", description: "Datos para transferencias", icon: "wallet-outline" },
  ] },
  { title: "TU EQUIPO", items: [
    { id: "correos", label: "Correos", description: "Avisos y premios por mail", icon: "mail-outline" },
    { id: "equipo", label: "Administradores", description: "Personas y permisos", icon: "shield-checkmark-outline" },
  ] },
];

type Props = { section: AdminSection; onSelect: (section: AdminSection) => void;
  superadmin: boolean; pendingPayments: number; pendingRequests: number; openGames: number; loading: boolean };

export default function AdminNavigation(props: Props) {
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [expanded, setExpanded] = useState(true);
  const selected = groups.flatMap((group) => group.items).find((item) => item.id === props.section)!;
  const pending = props.pendingPayments + props.pendingRequests;
  const countFor = (id: AdminSection) => id === "pagos" ? props.pendingPayments : id === "solicitudes" ? props.pendingRequests : 0;
  return <View style={{ gap: 18 }}>
    <LinearGradient colors={["#0F1115", "#123E2A", "#146437"]}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <View style={styles.orbit} />
      <View style={styles.row}>
        <Text style={styles.brand}>PRODE<Text style={{ color: "#59DF91" }}>22</Text></Text>
        <View style={styles.role}><Ionicons name="shield-checkmark" size={13} color="#FFE083" />
          <Text style={styles.roleText}>{props.superadmin ? "SUPERADMIN" : "ADMIN"}</Text></View>
      </View>
      <View style={{ gap: 7 }}>
        <Text style={styles.heroTitle}>La cancha está{String.fromCharCode(10)}en tus manos.</Text>
        <Text style={styles.heroSubtitle}>Organizá las fechas. Acompañá a los jugadores.</Text>
      </View>
      <View style={styles.metrics}>
        <View style={styles.metric}><Text style={styles.metricNumber}>{props.loading ? "—" : props.openGames}</Text>
          <Text style={styles.metricLabel}>Prodes abiertos</Text></View>
        <View style={styles.divider} />
        <View style={styles.metric}><Text style={[styles.metricNumber, { color: "#FFE083" }]}>{props.loading ? "—" : pending}</Text>
          <Text style={styles.metricLabel}>Por revisar</Text></View>
      </View>
    </LinearGradient>

    <View style={styles.row}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[styles.menuTitle, { color: colors.text.primary }]}>{expanded ? "Tu centro de control" : selected.label}</Text>
        <Text style={{ color: colors.text.secondary, fontSize: 13 }}>{expanded ? "Elegí por dónde seguimos" : selected.description}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        accessibilityLabel={expanded ? "Contraer menú de administración" : "Ver menú de administración"}
        onPress={() => setExpanded((value) => !value)}
        style={[styles.menuButton, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Ionicons name={expanded ? "chevron-up" : "grid-outline"} size={18} color={colors.primary} />
        <Text style={{ color: colors.text.primary, fontWeight: "700", fontSize: 12 }}>Menú</Text>
      </Pressable>
    </View>

    {expanded && groups.map((group) => <View key={group.title} style={{ gap: 10 }}>
      <Text style={[styles.groupTitle, { color: colors.text.secondary }]}>{group.title}</Text>
      <View style={styles.grid}>{group.items.filter((item) => item.id !== "equipo" || props.superadmin).map((item) => {
        const active = props.section === item.id;
        const count = countFor(item.id);
        return <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: active }}
          onPress={() => { props.onSelect(item.id); setExpanded(false); }}
          style={({ pressed }) => [styles.tile, { backgroundColor: active ? (isDark ? "#153B29" : "#E9F8EE") : colors.surface,
            borderColor: active ? colors.primary : colors.border, opacity: pressed ? 0.75 : 1 }]}>
          <View style={styles.row}>
            <View style={[styles.icon, { backgroundColor: active ? "#18A558" : (isDark ? "#24332A" : "#EDF5EF") }]}>
              <Ionicons name={item.icon} size={22} color={active ? "#FFFFFF" : colors.primary} />
            </View>
            {count > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{count > 99 ? "99+" : count}</Text></View>
              : <Ionicons name={active ? "checkmark-circle" : "arrow-forward"} size={17} color={active ? colors.primary : colors.text.secondary} />}
          </View>
          <Text style={[styles.tileTitle, { color: colors.text.primary }]}>{item.label}</Text>
          <Text style={[styles.tileDescription, { color: colors.text.secondary }]}>{item.description}</Text>
        </Pressable>;
      })}</View>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  hero: { borderRadius: 24, padding: 23, gap: 24, overflow: "hidden" },
  orbit: { position: "absolute", right: -70, top: 30, height: 240, width: 240, borderRadius: 120, borderWidth: 38, borderColor: "#6EED9F", opacity: 0.07 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  brand: { color: "#FFFFFF", fontSize: 22, fontWeight: "900", letterSpacing: 1 },
  role: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 20, backgroundColor: "#FFFFFF12", borderWidth: 1, borderColor: "#FFE08340" },
  roleText: { color: "#FFE083", fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  heroTitle: { color: "#FFFFFF", fontSize: 30, lineHeight: 35, fontWeight: "900" },
  heroSubtitle: { color: "#C6E1D1", fontSize: 13, lineHeight: 20, maxWidth: 290 },
  metrics: { flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: "#FFFFFF22", paddingTop: 18 },
  metric: { flex: 1, gap: 3 }, metricNumber: { color: "#FFFFFF", fontSize: 29, fontWeight: "900" },
  metricLabel: { color: "#C6E1D1", fontSize: 12 }, divider: { height: 36, width: 1, backgroundColor: "#FFFFFF22", marginRight: 22 },
  menuTitle: { fontSize: 20, fontWeight: "900" }, menuButton: { borderWidth: 1, borderRadius: 12, padding: 10, flexDirection: "row", gap: 6, alignItems: "center" },
  groupTitle: { fontSize: 10, letterSpacing: 1.8, fontWeight: "800", marginTop: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: { flexBasis: "47%", flexGrow: 1, minWidth: 135, borderWidth: 1, borderRadius: 18, padding: 16, gap: 8 },
  icon: { height: 40, width: 40, borderRadius: 13, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  tileTitle: { fontWeight: "800", fontSize: 15 }, tileDescription: { fontSize: 12, lineHeight: 17 },
  badge: { backgroundColor: "#FFE083", borderRadius: 20, paddingHorizontal: 8, paddingVertical: 4 },
  badgeText: { color: "#102C20", fontSize: 11, fontWeight: "900" },
});
