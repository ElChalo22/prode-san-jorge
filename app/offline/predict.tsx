import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { supabase } from "../../lib/supabase";
import { useStaffRole } from "../../lib/useStaffRole";
import { uploadImage } from "../../lib/userUploads";
import { getOpenProdeGames, type ProdeGameWithDetails } from "../../services/prodeGames";
import { darkColors, lightColors } from "../../theme/colors";

type Pick = "1" | "X" | "2" | "1X" | "X2";
const choices: Pick[] = ["1", "X", "2", "1X", "X2"];

export default function OfflinePredictionScreen() {
  const params = useLocalSearchParams<{ playerId?: string; username?: string }>();
  const { role, loading: checkingRole } = useStaffRole();
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [games, setGames] = useState<ProdeGameWithDetails[]>([]);
  const [gameId, setGameId] = useState("");
  const [played, setPlayed] = useState<string[]>([]);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [paperPath, setPaperPath] = useState<string | null>(null);
  const [receivedCash, setReceivedCash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirming, setConfirming] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const savingRef = useRef(false);
  const errorMessage = (caught: unknown, fallback: string) => {
    if (caught && typeof caught === "object" && "message" in caught && typeof caught.message === "string") return caught.message;
    return fallback;
  };

  useFocusEffect(useCallback(() => {
    if (!role || !params.playerId) return;
    let active = true;
    setLoading(true);
    void Promise.all([
      getOpenProdeGames(),
      supabase.from("participations").select("prode_game_id").eq("offline_player_id", params.playerId),
    ]).then(([open, entries]) => {
      if (entries.error) throw entries.error;
      if (active) {
        setGames(open);
        setPlayed((entries.data ?? []).map((entry) => entry.prode_game_id));
        setGameId((current) => open.some((item) => item.id === current) ? current : open[0]?.id ?? "");
      }
    }).catch((caught) => { if (active) setError(errorMessage(caught, "No pudimos cargar las fechas.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [role, params.playerId]));

  const game = games.find((item) => item.id === gameId);
  const matches = useMemo(() => game?.matchdays.flatMap((day) => day.matches)
    .sort((a, b) => new Date(a.kickoff_at).getTime() - new Date(b.kickoff_at).getTime()) ?? [], [game]);
  const doubleCount = Object.values(picks).filter((value) => value === "1X" || value === "X2").length;
  const complete = matches.length > 0 && matches.every((match) => !!picks[match.id]);
  const alreadyPlayed = played.includes(gameId);

  const attachPaper = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Iniciá sesión como admin.");
      const path = await uploadImage("offline-paper", user.id);
      if (path) setPaperPath(path);
    } catch (caught) { setError(errorMessage(caught, "No pudimos adjuntar la foto.")); }
    finally { setBusy(false); }
  };

  const submit = async () => {
    if (savingRef.current || busy || success) return;
    if (!params.playerId || !game || !complete || !paperPath || !receivedCash) {
      setConfirming(false);
      setError("Elegí un jugador y un prode, completá los pronósticos, adjuntá el papel y confirmá el efectivo recibido.");
      return;
    }
    savingRef.current = true;
    setConfirming(false);
    setBusy(true); setError(null);
    try {
      const { error: requestError } = await supabase.rpc("confirm_offline_entry", {
        target_player_id: params.playerId, target_game_id: game.id,
        selections: matches.map((match) => ({ matchId: match.id, pick: picks[match.id] })),
        paper_object_path: paperPath, cash_received: true,
      });
      if (requestError) throw requestError;
      setSuccess("@" + (params.username ?? "Jugador") + " Ⓟ quedó aprobado. Se registró ARS " + game.entry_fee + " en efectivo.");
    } catch (caught) { setError(errorMessage(caught, "No pudimos confirmar la jugada.")); }
    finally { savingRef.current = false; setBusy(false); }
  };

  if (checkingRole) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  if (!role) return <View style={styles.center}><Text>Acceso solo para admins.</Text></View>;
  if (success) return <View style={[styles.content, { flex: 1, backgroundColor: colors.background }]}>
    <Text style={[styles.title, { color: colors.text.primary }]}>Jugada confirmada</Text>
    <Text style={{ color: colors.text.primary }}>{success}</Text>
    <Pressable onPress={() => router.replace("/offline")} style={[styles.button, { backgroundColor: colors.primary }]}>
      <Text style={styles.buttonText}>Volver a jugadores</Text>
    </Pressable>
  </View>;
  return <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
    <Pressable onPress={() => router.back()} accessibilityLabel="Volver a jugadores presenciales">
      <Ionicons name="arrow-back" size={25} color={colors.text.primary} />
    </Pressable>
    <Text style={[styles.title, { color: colors.text.primary }]}>@{params.username ?? "Jugador"} Ⓟ</Text>
    <Text style={{ color: colors.text.secondary }}>Elegí la fecha, copiá el papel y registrá el efectivo. Al guardar, se confirma sin revisión posterior.</Text>
    {loading && <ActivityIndicator color={colors.primary} />}
    {error && <Text style={{ color: colors.danger }}>{error}</Text>}
    {!loading && games.length === 0 && <Text style={{ color: colors.text.secondary }}>No hay prodes abiertos.</Text>}
    {games.map((item) => <Pressable key={item.id} disabled={busy || confirming}
      onPress={() => { setGameId(item.id); setPicks({}); setPaperPath(null); setReceivedCash(false); }}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: item.id === gameId ? colors.primary : colors.border }]}>
      <Text style={{ color: colors.text.primary, fontWeight: "800" }}>{item.name}</Text>
      <Text style={{ color: colors.text.secondary }}>Entrada ARS {item.entry_fee} · {played.includes(item.id) ? "Ya participó" : "Abierto"}</Text>
    </Pressable>)}
    {game && alreadyPlayed && <Text style={{ color: colors.text.secondary }}>Este jugador ya participa. Esta será otra jugada, con su propio papel y pago.</Text>}
    {game && <>
      <Text style={[styles.heading, { color: colors.text.primary }]}>Pronósticos ({Object.keys(picks).length}/{matches.length})</Text>
      <Text style={{ color: colors.text.secondary }}>Dobles: {doubleCount}/{game.double_chance_limit}</Text>
      {matches.map((match) => <View key={match.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "800" }}>{match.home_team.name} – {match.away_team.name}</Text>
        <View style={styles.row}>{choices.map((value) => {
          const selected = picks[match.id] === value;
          const limitReached = (value === "1X" || value === "X2") &&
            doubleCount >= game.double_chance_limit && !selected;
          return <Pressable key={value} disabled={limitReached || busy || confirming}
            onPress={() => setPicks((current) => ({ ...current, [match.id]: value }))}
            style={[styles.pick, { backgroundColor: selected ? colors.primary : colors.background, opacity: limitReached ? 0.4 : 1 }]}>
            <Text style={{ color: selected ? "#FFFFFF" : colors.text.primary, fontWeight: "800" }}>{value}</Text>
          </Pressable>;
        })}</View>
      </View>)}
      <Pressable disabled={busy || confirming} onPress={() => void attachPaper()}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: paperPath ? colors.primary : colors.border }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "800" }}>{paperPath ? "✓ Foto del papel adjuntada" : "Adjuntar foto del pronóstico en papel"}</Text>
        <Text style={{ color: colors.text.secondary }}>La foto es privada para los admins y respalda esta carga.</Text>
      </Pressable>
      <Pressable disabled={busy || confirming} onPress={() => setReceivedCash((current) => !current)}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: receivedCash ? colors.primary : colors.border }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "800" }}>{receivedCash ? "☑" : "☐"} Recibí ARS {game.entry_fee} en efectivo</Text>
      </Pressable>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "900" }}>Revisión antes de guardar</Text>
        {matches.map((match) => <Text key={match.id} style={{ color: colors.text.secondary }}>
          {match.home_team.name} – {match.away_team.name}: {picks[match.id] ?? "Sin elegir"}
        </Text>)}
      </View>
      <Text style={{ color: colors.text.secondary }}>Compará esta lista con el papel. Una vez confirmada, no se puede cambiar.</Text>
      {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
      {confirming ? <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.primary }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "900" }}>Confirmar jugada presencial</Text>
        <Text style={{ color: colors.text.primary }}>
          @{params.username ?? "Jugador"} · {matches.length} partidos · ARS {game.entry_fee} en efectivo. ¿Coincide con el papel?
        </Text>
        <Pressable onPress={() => void submit()} disabled={busy} style={[styles.button, { backgroundColor: colors.primary }]}>
          <Text style={styles.buttonText}>Aprobar automáticamente</Text>
        </Pressable>
        <Pressable onPress={() => setConfirming(false)} disabled={busy} style={styles.button}>
          <Text style={{ color: colors.text.primary, fontWeight: "800" }}>Volver a revisar</Text>
        </Pressable>
      </View> : <Pressable disabled={busy || !paperPath || !receivedCash || !complete}
        onPress={() => { setError(null); setConfirming(true); }}
        style={[styles.button, { backgroundColor: colors.primary, opacity: busy || !paperPath || !receivedCash || !complete ? 0.5 : 1 }]}>
        <Text style={styles.buttonText}>{busy ? "Guardando…" : "Guardar y aprobar jugada"}</Text>
      </Pressable>}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 55, paddingHorizontal: 20, paddingBottom: 90, gap: 13 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 27, fontWeight: "900" }, heading: { fontSize: 20, fontWeight: "900", marginTop: 8 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 6 },
  row: { flexDirection: "row", gap: 7, flexWrap: "wrap", marginTop: 5 },
  pick: { minWidth: 47, borderRadius: 9, paddingVertical: 10, paddingHorizontal: 9, alignItems: "center" },
  button: { padding: 17, alignItems: "center", borderRadius: 12 }, buttonText: { color: "#FFFFFF", fontWeight: "900" },
});
