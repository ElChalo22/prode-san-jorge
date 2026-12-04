import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { supabase } from "../../lib/supabase";
import { useStaffRole } from "../../lib/useStaffRole";
import { darkColors, lightColors } from "../../theme/colors";

type OfflinePlayer = { id: string; username: string; last_played_at: string | null };
type OfflinePrize = { winner_id: string; username: string; game_name: string; amount: number; paid_at: string | null };
type CashEntry = { entry_id: string; username: string; game_name: string; amount: number;
  received_at: string; received_by: string; paper_path: string };

export default function OfflinePlayersScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { role, loading: checkingRole } = useStaffRole();
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [section, setSection] = useState(mode === "existing" ? "existing" : "new");
  const [players, setPlayers] = useState<OfflinePlayer[]>([]);
  const [prizes, setPrizes] = useState<OfflinePrize[]>([]);
  const [entries, setEntries] = useState<CashEntry[]>([]);
  const [username, setUsername] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!role) return;
    let active = true;
    void Promise.all([
      supabase.from("offline_players").select("id,username,last_played_at")
        .order("last_played_at", { ascending: false, nullsFirst: false }).order("username", { ascending: true }),
      supabase.rpc("offline_prizes_admin"),
      supabase.rpc("offline_entries_admin"),
    ]).then(([roster, awards, cash]) => {
        if (active) {
          if (roster.error || awards.error || cash.error)
            setError(roster.error?.message ?? awards.error?.message ?? cash.error?.message ?? "No pudimos cargar.");
          else { setPlayers(roster.data ?? []); setPrizes(awards.data ?? []); setEntries(cash.data ?? []); }
        }
      });
    return () => { active = false; };
  }, [role]));

  const createPlayer = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const { data, error: requestError } = await supabase.rpc("create_offline_player", { new_username: username.trim() });
      if (requestError) throw requestError;
      setUsername("");
      router.push({ pathname: "/offline/predict", params: { playerId: data, username: username.trim() } });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "No pudimos crear el jugador.";
      setError(message); Alert.alert("No se pudo guardar", message);
    } finally { setBusy(false); }
  };

  const markPaid = async (prize: OfflinePrize) => {
    setBusy(true); setError(null);
    try {
      const { error: requestError } = await supabase.rpc("mark_offline_prize_paid", { target_winner_id: prize.winner_id });
      if (requestError) throw requestError;
      setPrizes((current) => current.map((item) => item.winner_id === prize.winner_id
        ? { ...item, paid_at: new Date().toISOString() } : item));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "No pudimos registrar el premio."); }
    finally { setBusy(false); }
  };
  const openPaper = async (path: string) => {
    const { data, error: signedError } = await supabase.storage.from("offline-paper").createSignedUrl(path, 60);
    if (signedError || !data?.signedUrl) { setError(signedError?.message ?? "No pudimos abrir el papel."); return; }
    await Linking.openURL(data.signedUrl);
  };

  if (checkingRole) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  if (!role) return <View style={styles.center}><Text>Acceso solo para admins.</Text></View>;

  return <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}
    keyboardShouldPersistTaps="handled">
    <Pressable onPress={() => router.back()} accessibilityLabel="Volver a Administración">
      <Ionicons name="arrow-back" size={25} color={colors.text.primary} />
    </Pressable>
    <Text style={[styles.title, { color: colors.text.primary }]}>Jugadores presenciales</Text>
    <Text style={{ color: colors.text.secondary }}>Ⓟ significa jugador presencial. Una ficha conserva su historial en todas las fechas.</Text>
    <View style={styles.row}>
      {(["new", "existing"] as const).map((item) => <Pressable key={item} onPress={() => { setSection(item); setError(null); }}
        style={[styles.option, { backgroundColor: section === item ? colors.primary : colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: section === item ? "#FFFFFF" : colors.text.primary, fontWeight: "800" }}>
          {item === "new" ? "Nuevo participante" : "Agregar pronóstico"}
        </Text>
      </Pressable>)}
    </View>
    {error && <Text style={{ color: colors.danger }}>{error}</Text>}
    {section === "new" ? <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={{ color: colors.text.primary, fontWeight: "800" }}>Nombre de usuario</Text>
      <TextInput value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false}
        maxLength={24} placeholder="Apodo del jugador" placeholderTextColor={colors.text.secondary}
        style={[styles.input, { color: colors.text.primary, borderColor: colors.border }]} />
      <Text style={{ color: colors.text.secondary }}>Usá el apodo de una persona que te entregó una jugada en papel. La foto y el efectivo se registran en el siguiente paso.</Text>
      <Pressable disabled={busy || username.trim().length < 3} onPress={() => void createPlayer()}
        style={[styles.button, { backgroundColor: colors.primary, opacity: busy || username.trim().length < 3 ? 0.5 : 1 }]}>
        <Text style={styles.buttonText}>{busy ? "Guardando…" : "Guardar y cargar pronóstico"}</Text>
      </Pressable>
    </View> : <>
      <TextInput value={query} onChangeText={setQuery} placeholder="Buscar apodo guardado"
        placeholderTextColor={colors.text.secondary} style={[styles.input,
          { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text.primary }]} />
      {players.filter((item) => item.username.toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es")))
        .map((item) => <Pressable key={item.id}
          onPress={() => router.push({ pathname: "/offline/predict", params: { playerId: item.id, username: item.username } })}
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={{ color: colors.text.primary, fontWeight: "800" }}>@{item.username} Ⓟ</Text>
          <Text style={{ color: colors.primary }}>Cargar pronóstico →</Text>
        </Pressable>)}
      {players.length === 0 && <Text style={{ color: colors.text.secondary }}>Todavía no hay jugadores presenciales guardados.</Text>}
    </>}
    {prizes.some((prize) => !prize.paid_at) && <>
      <Text style={[styles.title, { color: colors.text.primary, fontSize: 21 }]}>Premios presenciales pendientes</Text>
      {prizes.filter((prize) => !prize.paid_at).map((prize) => <View key={prize.winner_id}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "800" }}>@{prize.username} Ⓟ · {prize.game_name}</Text>
        <Text style={{ color: colors.text.secondary }}>ARS {prize.amount}</Text>
        <Pressable disabled={busy} onPress={() => Alert.alert("Registrar pago de premio",
          "¿Ya entregaste el premio en efectivo a @" + prize.username + "?",
          [{ text: "Cancelar", style: "cancel" }, { text: "Sí, pagado", onPress: () => void markPaid(prize) }])}>
          <Text style={{ color: colors.primary, fontWeight: "800" }}>Marcar como pagado</Text>
        </Pressable>
      </View>)}
    </>}
    {entries.length > 0 && <>
      <Text style={[styles.title, { color: colors.text.primary, fontSize: 21 }]}>Últimos cobros en efectivo</Text>
      {entries.map((entry) => <View key={entry.entry_id}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "800" }}>@{entry.username} Ⓟ · {entry.game_name}</Text>
        <Text style={{ color: colors.text.secondary }}>ARS {entry.amount} · recibió @{entry.received_by}</Text>
        <Text style={{ color: colors.text.secondary }}>{new Date(entry.received_at).toLocaleString("es-AR")}</Text>
        <Pressable onPress={() => void openPaper(entry.paper_path)}>
          <Text style={{ color: colors.primary, fontWeight: "800" }}>Ver foto del papel</Text>
        </Pressable>
      </View>)}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 55, paddingHorizontal: 20, paddingBottom: 80, gap: 14 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 29, fontWeight: "900" }, row: { flexDirection: "row", gap: 8 },
  option: { flex: 1, padding: 12, borderRadius: 12, borderWidth: 1, alignItems: "center" },
  card: { padding: 16, gap: 12, borderWidth: 1, borderRadius: 15 },
  input: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 16 },
  button: { padding: 15, borderRadius: 12, alignItems: "center" },
  buttonText: { color: "#FFFFFF", fontWeight: "900" },
});
