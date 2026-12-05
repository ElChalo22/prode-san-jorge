import { Ionicons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { supabase } from "../../lib/supabase";
import { darkColors, lightColors } from "../../theme/colors";

type RemovalGame = { game_id: string; game_name: string; game_status: string; play_count: number };
type RemovalUser = { user_id: string; username: string | null; full_name: string | null; play_count: number };
type Prediction = { match_id: string; home_team: string; away_team: string; kickoff_at: string;
  prediction: string; secondary_prediction: string | null; is_double_chance: boolean };
type RemovalPlay = { play_id: string; entry_number: number; status: string; created_at: string;
  submitted_at: string | null; confirmed_at: string | null; hits: number; predictions: Prediction[] };
type RemovalResult = { deleted: boolean; email_queued: boolean; email_automation_enabled: boolean };

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");
const userName = (user: RemovalUser) =>
  user.username ? "@" + user.username : user.full_name || "Usuario";
const statusLabel: Record<string, string> = {
  draft: "Borrador",
  pending_payment: "Pendiente de pago",
  payment_under_review: "En revisión",
  confirmed: "Confirmada",
  rejected: "Rechazada",
  expired: "Vencida",
};
const gameStatus: Record<string, string> = {
  draft: "Borrador", open: "Abierto", closed: "Cerrado", finished: "Finalizado",
};

export default function DeleteUserPlaysPanel() {
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [games, setGames] = useState<RemovalGame[]>([]);
  const [users, setUsers] = useState<RemovalUser[]>([]);
  const [plays, setPlays] = useState<RemovalPlay[]>([]);
  const [selectedGameId, setSelectedGameId] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedPlayId, setSelectedPlayId] = useState("");
  const [reason, setReason] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [loadingGames, setLoadingGames] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingPlays, setLoadingPlays] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoadingGames(true);
      setError("");
      const { data, error: requestError } = await supabase.rpc("admin_play_removal_games");
      if (!active) return;
      if (requestError) setError("No se pudieron cargar los prodes.");
      else setGames((data ?? []) as RemovalGame[]);
      setLoadingGames(false);
    };
    void load();
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!selectedGameId) return;
    let active = true;
    const load = async () => {
      setLoadingUsers(true);
      setUsers([]);
      setSelectedUserId("");
      setPlays([]);
      setSelectedPlayId("");
      setReason("");
      setUserSearch("");
      setError("");
      const { data, error: requestError } = await supabase.rpc("admin_play_removal_users", {
        target_game_id: selectedGameId,
      });
      if (!active) return;
      if (requestError) setError("No se pudieron cargar los usuarios de este prode.");
      else setUsers((data ?? []) as RemovalUser[]);
      setLoadingUsers(false);
    };
    void load();
    return () => { active = false; };
  }, [selectedGameId, retry]);

  useEffect(() => {
    if (!selectedGameId || !selectedUserId) return;
    let active = true;
    const load = async () => {
      setLoadingPlays(true);
      setPlays([]);
      setSelectedPlayId("");
      setReason("");
      setError("");
      const { data, error: requestError } = await supabase.rpc("admin_play_removal_plays", {
        target_game_id: selectedGameId,
        target_user_id: selectedUserId,
      });
      if (!active) return;
      if (requestError) setError("No se pudieron cargar las jugadas de este usuario.");
      else setPlays((data ?? []) as RemovalPlay[]);
      setLoadingPlays(false);
    };
    void load();
    return () => { active = false; };
  }, [selectedGameId, selectedUserId, retry]);

  const visibleUsers = useMemo(() => {
    const term = normalize(userSearch.trim());
    if (!term) return users;
    return users.filter((user) => normalize(userName(user) + " " + (user.full_name ?? "")).includes(term));
  }, [userSearch, users]);
  const selectedGame = games.find((game) => game.game_id === selectedGameId);
  const selectedUser = users.find((user) => user.user_id === selectedUserId);

  const selectGame = (id: string) => {
    setSelectedGameId(id);
    setSelectedUserId("");
    setSelectedPlayId("");
    setReason("");
    setPlays([]);
  };
  const selectUser = (id: string) => {
    setSelectedUserId(id);
    setSelectedPlayId("");
    setReason("");
    setPlays([]);
  };

  const confirmRemoval = (play: RemovalPlay) => {
    if (!selectedGame || !selectedUser || reason.trim().length < 5 || deletingId) return;
    Alert.alert(
      "Eliminar jugada",
      "Se eliminará la jugada " + play.entry_number + " de " + userName(selectedUser) +
        " en " + selectedGame.game_name + ". El motivo se enviará por correo si el usuario tiene un email verificado.",
      [
        { text: "Cancelar", style: "cancel" },
        { text: "Eliminar jugada", style: "destructive", onPress: () => { void removePlay(play); } },
      ],
    );
  };

  const removePlay = async (play: RemovalPlay) => {
    if (!selectedGameId || !selectedUserId || deletingId) return;
    setDeletingId(play.play_id);
    setError("");
    const { data, error: requestError } = await supabase.rpc("admin_remove_participation_with_reason", {
      target_game_id: selectedGameId,
      target_user_id: selectedUserId,
      target_participation_id: play.play_id,
      reason: reason.trim(),
    });
    if (requestError) {
      setError(requestError.message || "No se pudo eliminar la jugada.");
      setDeletingId("");
      return;
    }
    const result = data as RemovalResult;
    const remaining = Math.max(0, Number(selectedUser?.play_count ?? plays.length) - 1);
    setPlays((current) => current.filter((item) => item.play_id !== play.play_id));
    setUsers((current) => current.flatMap((user) => {
      if (user.user_id !== selectedUserId) return [user];
      if (remaining === 0) return [];
      return [{ ...user, play_count: remaining }];
    }));
    setSelectedPlayId("");
    setReason("");
    setDeletingId("");
    if (!result?.email_queued) {
      Alert.alert("Jugada eliminada", "No se encontró un correo verificado para enviarle el motivo al usuario.");
    } else if (!result.email_automation_enabled) {
      Alert.alert("Jugada eliminada", "El aviso con el motivo quedó en cola, pero los correos están pausados en el panel de administración.");
    } else {
      Alert.alert("Jugada eliminada", "El aviso con el motivo quedó en la cola de correo para " + userName(selectedUser!) + ".");
    }
  };

  return <View style={styles.panel}>
    <View style={styles.header}>
      <View style={styles.headerIcon}><Ionicons name="trash-outline" size={23} color="#FFFFFF" /></View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: colors.text.primary }]}>Eliminar jugadas</Text>
        <Text style={{ color: colors.text.secondary }}>Elegí un prode y un usuario para revisar sus participaciones.</Text>
      </View>
    </View>

    {error ? <View style={[styles.notice, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.danger, flex: 1 }}>{error}</Text>
      <Pressable accessibilityRole="button" onPress={() => setRetry((value) => value + 1)}>
        <Text style={{ color: colors.primary, fontWeight: "800" }}>Reintentar</Text>
      </Pressable>
    </View> : null}

    <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>1. Seleccioná el prode</Text>
    {loadingGames ? <ActivityIndicator accessibilityLabel="Cargando prodes" color={colors.primary} /> : games.length === 0 ?
      <Text style={{ color: colors.text.secondary }}>No hay prodes con jugadas de usuarios.</Text> :
      games.map((game) => {
        const selected = selectedGameId === game.game_id;
        return <Pressable key={game.game_id} accessibilityRole="button"
          accessibilityState={{ selected }}
          disabled={!!deletingId} onPress={() => selectGame(game.game_id)}
          style={[styles.card, styles.selector, { backgroundColor: selected ? (isDark ? "#153B29" : "#E9F8EE") : colors.surface,
            borderColor: selected ? colors.primary : colors.border }]}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.cardTitle, { color: colors.text.primary }]}>{game.game_name}</Text>
            <Text style={{ color: colors.text.secondary }}>{gameStatus[game.game_status] ?? game.game_status} · {game.play_count} jugadas</Text>
          </View>
          <Ionicons name={selected ? "checkmark-circle" : "chevron-forward"} size={20} color={selected ? colors.primary : colors.text.secondary} />
        </Pressable>;
      })}

    {selectedGame ? <>
      <Text style={[styles.sectionTitle, { color: colors.text.primary, marginTop: 12 }]}>2. Seleccioná el usuario</Text>
      <TextInput value={userSearch} onChangeText={setUserSearch} placeholder="Buscar por usuario o nombre"
        placeholderTextColor={colors.text.secondary} accessibilityLabel="Buscar usuario"
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      {loadingUsers ? <ActivityIndicator accessibilityLabel="Cargando usuarios" color={colors.primary} /> : users.length === 0 ?
        <Text style={{ color: colors.text.secondary }}>Este prode no tiene jugadas de usuarios registradas.</Text> :
        visibleUsers.length === 0 ? <Text style={{ color: colors.text.secondary }}>No hay usuarios que coincidan con la búsqueda.</Text> :
        visibleUsers.map((user) => {
          const selected = selectedUserId === user.user_id;
          return <Pressable key={user.user_id} accessibilityRole="button"
            accessibilityState={{ selected }}
            disabled={!!deletingId} onPress={() => selectUser(user.user_id)}
            style={[styles.card, styles.selector, { backgroundColor: selected ? (isDark ? "#153B29" : "#E9F8EE") : colors.surface,
              borderColor: selected ? colors.primary : colors.border }]}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[styles.cardTitle, { color: colors.text.primary }]}>{userName(user)}</Text>
              {user.full_name && user.username && <Text style={{ color: colors.text.secondary }}>{user.full_name}</Text>}
              <Text style={{ color: colors.text.secondary }}>{user.play_count} {user.play_count === 1 ? "jugada" : "jugadas"}</Text>
            </View>
            <Ionicons name={selected ? "checkmark-circle" : "chevron-forward"} size={20} color={selected ? colors.primary : colors.text.secondary} />
          </Pressable>;
        })}
    </> : null}

    {selectedUser && selectedGame ? <>
      <Text style={[styles.sectionTitle, { color: colors.text.primary, marginTop: 12 }]}>Jugadas de {userName(selectedUser)}</Text>
      <Text style={{ color: colors.text.secondary }}>Las predicciones se muestran antes de elegir qué jugada retirar.</Text>
      {loadingPlays ? <ActivityIndicator accessibilityLabel="Cargando jugadas" color={colors.primary} /> : plays.length === 0 ?
        <Text style={{ color: colors.text.secondary }}>Este usuario ya no tiene jugadas en este prode.</Text> :
        plays.map((play) => {
          const selected = selectedPlayId === play.play_id;
          return <View key={play.play_id} style={[styles.card, { backgroundColor: colors.surface, borderColor: selected ? colors.primary : colors.border }]}>
            <View style={styles.playHeader}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.cardTitle, { color: colors.text.primary }]}>Jugada {play.entry_number} · {statusLabel[play.status] ?? play.status}</Text>
                <Text style={{ color: colors.text.secondary }}>
                  {new Date(play.created_at).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "medium", timeStyle: "short" })}
                  {play.hits > 0 ? " · " + play.hits + " aciertos" : ""}
                </Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityState={{ selected }}
                disabled={!!deletingId} onPress={() => { setSelectedPlayId(selected ? "" : play.play_id); setReason(""); }}
                style={[styles.smallButton, { backgroundColor: selected ? colors.primary : (isDark ? "#26372D" : "#EDF5EF") }]}>
                <Text style={{ color: selected ? "#FFFFFF" : colors.primary, fontWeight: "800" }}>
                  {selected ? "Seleccionada" : "Seleccionar"}
                </Text>
              </Pressable>
            </View>

            {play.predictions.length === 0 ? <Text style={{ color: colors.text.secondary }}>No hay predicciones cargadas.</Text> :
              play.predictions.map((prediction) => <View key={prediction.match_id} style={styles.prediction}>
                <Text style={[styles.matchName, { color: colors.text.primary }]}>{prediction.home_team} vs. {prediction.away_team}</Text>
                <Text style={[styles.pick, { color: colors.primary }]}>
                  {prediction.prediction}{prediction.secondary_prediction ? " + " + prediction.secondary_prediction : ""}
                </Text>
              </View>)}

            {selected && <View style={styles.reasonBox}>
              <Text style={[styles.reasonLabel, { color: colors.text.primary }]}>Motivo que recibirá el usuario por email</Text>
              <TextInput value={reason} onChangeText={setReason} multiline maxLength={1000}
                placeholder="Explicá por qué se elimina esta jugada"
                placeholderTextColor={colors.text.secondary}
                accessibilityLabel="Motivo para eliminar la jugada"
                textAlignVertical="top"
                style={[styles.input, styles.reasonInput, { backgroundColor: colors.background, color: colors.text.primary, borderColor: colors.border }]} />
              <Text style={{ color: colors.text.secondary, fontSize: 12 }}>Ingresá al menos 5 caracteres. El motivo también quedará guardado en el historial de auditoría.</Text>
              <Pressable accessibilityRole="button" disabled={!!deletingId || reason.trim().length < 5}
                onPress={() => confirmRemoval(play)}
                style={[styles.deleteButton, { backgroundColor: colors.danger, opacity: deletingId || reason.trim().length < 5 ? 0.55 : 1 }]}>
                {deletingId === play.play_id ? <ActivityIndicator color="#FFFFFF" /> :
                  <Text style={styles.deleteButtonText}>Eliminar jugada</Text>}
              </Pressable>
            </View>}
          </View>;
        })}
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 4 },
  headerIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: "#D64545", alignItems: "center", justifyContent: "center" },
  title: { fontSize: 22, fontWeight: "900" },
  sectionTitle: { fontSize: 17, fontWeight: "900" },
  card: { borderWidth: 1, borderRadius: 15, padding: 14, gap: 12 },
  selector: { flexDirection: "row", alignItems: "center" },
  cardTitle: { fontSize: 15, fontWeight: "800" },
  notice: { borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15 },
  playHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  smallButton: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10 },
  prediction: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderTopWidth: 1, borderTopColor: "#8A9A8F30", paddingTop: 9 },
  matchName: { flex: 1, fontSize: 13, fontWeight: "600" },
  pick: { fontSize: 14, fontWeight: "900" },
  reasonBox: { borderTopWidth: 1, borderTopColor: "#8A9A8F30", paddingTop: 12, gap: 9 },
  reasonLabel: { fontSize: 14, fontWeight: "800" },
  reasonInput: { minHeight: 94 },
  deleteButton: { alignItems: "center", justifyContent: "center", minHeight: 48, paddingHorizontal: 16, borderRadius: 13 },
  deleteButtonText: { color: "#FFFFFF", fontWeight: "900", fontSize: 15 },
});
