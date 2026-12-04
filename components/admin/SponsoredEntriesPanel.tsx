import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { supabase } from "../../lib/supabase";
import { darkColors, lightColors } from "../../theme/colors";

type Game = { id: string; name: string; status: string; game_type: string; entry_fee: number;
  currency: string; archived_at: string | null; closes_at: string; sponsored_entry_count: number };
type Batch = { entry_count: number; id: string; prode_game_id: string; game_name: string; currency: string; organizer: string; cash_reference: string; amount: number };
type Payout = { id: string; game_name: string; currency: string; organizer: string; cash_reference: string; username: string; prize_amount: number };
type Report = { batches: Batch[]; payouts: Payout[] };
const maxSponsoredEntries = 100;
const money = (amount: number, currency: string) => `${currency} ${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(amount)}`;

export default function SponsoredEntriesPanel({ games, onSaved }: { games: Game[]; onSaved: () => Promise<void> }) {
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [report, setReport] = useState<Report>({ batches: [], payouts: [] });
  const [gameId, setGameId] = useState("");
  const [organizer, setOrganizer] = useState("");
  const [reference, setReference] = useState("");
  const [cash, setCash] = useState("");
  const [count, setCount] = useState("22");
  const [confirming, setConfirming] = useState(false);
  const [returning, setReturning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void supabase.rpc("sponsored_entries_admin").then(({ data, error: requestError }) => {
      if (!active) return;
      if (requestError) setError(requestError.message);
      else if (data) setReport(data as Report);
    });
    return () => { active = false; };
  }, []);

  const available = games.filter((game) => game.status === "open" && !game.archived_at && Number(game.entry_fee) > 0
    && Date.parse(game.closes_at) > Date.now()
    && ["automatic", "express"].includes(game.game_type) && game.sponsored_entry_count < maxSponsoredEntries);
  const selected = available.find((game) => game.id === gameId);
  const minimum = selected?.sponsored_entry_count ? 1 : 10;
  const remaining = maxSponsoredEntries - (selected?.sponsored_entry_count ?? 0);
  const batchSize = Number(count);
  const validCount = /^\d{1,3}$/.test(count) && batchSize >= minimum && batchSize <= remaining;
  const total = selected && validCount ? Math.round(Number(selected.entry_fee) * batchSize * 100) / 100 : 0;
  const received = /^[0-9]+(?:[.,][0-9]{1,2})?$/.test(cash.trim()) ? Number(cash.replace(",", ".")) : NaN;
  const valid = !!selected && validCount && organizer.trim().length >= 3 && reference.trim().length >= 3 && received === total;
  const border = { backgroundColor: colors.surface, borderColor: colors.border };
  const input = [styles.input, border, { color: colors.text.primary }];

  const refresh = async () => {
    const result = await supabase.rpc("sponsored_entries_admin");
    if (result.error) setError(result.error.message);
    else if (result.data) setReport(result.data as Report);
  };

  const add = async () => {
    if (busy || !valid || !selected || !confirming) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await supabase.rpc("add_sponsored_entries", {
        target_game_id: selected.id, organizer_name: organizer.trim(), cash_reference_value: reference.trim(), cash_received_amount: received,
        requested_count: batchSize,
      });
      if (result.error) { setError(result.error.message); return; }
      setGameId(""); setCash(""); setReference(""); setConfirming(false);
      setNotice("Aporte registrado. Las " + batchSize + " jugadas automáticas se agregaron al prode.");
      await refresh();
      await onSaved();
    } finally { setBusy(false); }
  };

  const markReturned = async (id: string) => {
    if (busy || returning !== id) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await supabase.rpc("mark_sponsored_payout_returned", { target_winner_id: id });
      if (result.error) { setError(result.error.message); return; }
      setReturning(null);
      setNotice("Devolución registrada.");
      await refresh();
    } finally { setBusy(false); }
  };

  return <View style={styles.panel}>
    <Text style={[styles.title, { color: colors.text.primary }]}>Añadir participantes automáticos</Text>
    <Text style={{ color: colors.text.secondary }}>Podés registrar varios aportes hasta sumar {maxSponsoredEntries} participantes automáticos por prode. Registralos antes del cierre y con más de cinco minutos de anticipación al primer partido. Si una cuenta automática gana, su parte se devuelve al organizador de su aporte.</Text>
    {available.length === 0 && <Text style={{ color: colors.text.secondary }}>No hay prodes abiertos disponibles para registrar un aporte.</Text>}
    {available.map((game) => <Pressable key={game.id} accessibilityRole="button" accessibilityState={{ selected: gameId === game.id }}
      disabled={busy} onPress={() => {
        setGameId(game.id);
        setCount(String(Math.min(game.sponsored_entry_count ? 10 : 22, maxSponsoredEntries - game.sponsored_entry_count)));
        setCash(""); setConfirming(false); setError(null);
      }}
      style={[styles.card, border, gameId === game.id && { borderColor: colors.primary }]}>
      <Text style={[styles.label, { color: colors.text.primary }]}>{game.name}</Text>
      <Text style={{ color: colors.text.secondary }}>{money(Number(game.entry_fee), game.currency)} por entrada</Text>
      <Text style={{ color: colors.text.secondary }}>
        {game.sponsored_entry_count} de {maxSponsoredEntries} automáticos · {maxSponsoredEntries - game.sponsored_entry_count} lugares disponibles
      </Text>
    </Pressable>)}
    {selected && <View style={[styles.card, border]}>
      <Text style={[styles.label, { color: colors.text.primary }]}>
        {minimum === remaining ? `Cantidad de participantes (${remaining})` : `Cantidad de participantes (${minimum} a ${remaining})`}
      </Text>
      <TextInput accessibilityLabel="Cantidad de participantes" value={count}
        onChangeText={(value) => { setCount(value.replace(/\D/g, "")); setCash(""); }}
        keyboardType="number-pad" maxLength={3} editable={!busy && !confirming} style={input} />
      {validCount ? <Text style={[styles.label, { color: colors.text.primary }]}>
        Efectivo requerido para {batchSize} entradas · {money(total, selected.currency)}
      </Text> : <Text style={{ color: colors.danger }}>
        {minimum === remaining ? `Ingresá ${remaining} participante.` : `Ingresá una cantidad entre ${minimum} y ${remaining}.`}
      </Text>}
      <TextInput accessibilityLabel="Organizador que aportó el efectivo" placeholder="Organizador que aportó el efectivo" placeholderTextColor={colors.text.secondary}
        value={organizer} onChangeText={setOrganizer} maxLength={100} editable={!busy && !confirming} style={input} />
      <TextInput accessibilityLabel="Referencia interna de efectivo" placeholder="Referencia interna de efectivo" placeholderTextColor={colors.text.secondary}
        value={reference} onChangeText={setReference} maxLength={80} editable={!busy && !confirming} style={input} />
      <TextInput accessibilityLabel="Importe recibido en efectivo" placeholder="Importe recibido en efectivo" placeholderTextColor={colors.text.secondary}
        value={cash} onChangeText={setCash} keyboardType="decimal-pad" editable={!busy && !confirming} style={input} />
      {confirming ? <>
        <Text style={{ color: colors.text.primary }}>Confirmá que recibiste {money(total, selected.currency)} de {organizer.trim()} para {selected.name}.</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void add()} style={[styles.button, { backgroundColor: colors.primary }]}>
          <Text style={styles.buttonText}>Confirmar efectivo y agregar {batchSize} jugadas</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirming(false)}><Text style={{ color: colors.primary }}>Volver a editar</Text></Pressable>
      </> : <Pressable accessibilityRole="button" disabled={busy || !valid} onPress={() => setConfirming(true)}
        style={[styles.button, { backgroundColor: colors.primary, opacity: valid ? 1 : 0.5 }]}>
        <Text style={styles.buttonText}>Revisar aporte</Text>
      </Pressable>}
    </View>}
    {error && <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</Text>}
    {notice && <Text accessibilityLiveRegion="polite" style={{ color: colors.primary }}>{notice}</Text>}
    <Text style={[styles.label, { color: colors.text.primary }]}>Devoluciones pendientes al organizador</Text>
    {report.payouts.length === 0 && <Text style={{ color: colors.text.secondary }}>No hay devoluciones pendientes.</Text>}
    {report.payouts.map((payout) => <View key={payout.id} style={[styles.card, border]}>
      <Text style={[styles.label, { color: colors.text.primary }]}>{payout.game_name} · @{payout.username}</Text>
      <Text style={{ color: colors.text.secondary }}>{payout.organizer} · {money(payout.prize_amount, payout.currency)} · Ref. {payout.cash_reference}</Text>
      {returning === payout.id && <Text style={{ color: colors.text.primary }}>Confirmá solo si ya devolviste este importe a {payout.organizer}.</Text>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => returning === payout.id ? void markReturned(payout.id) : setReturning(payout.id)}
        style={[styles.button, { backgroundColor: colors.primary }]}>
        <Text style={styles.buttonText}>{returning === payout.id ? "Confirmar devolución realizada" : "Registrar devolución"}</Text>
      </Pressable>
      {returning === payout.id && <Pressable accessibilityRole="button" disabled={busy} onPress={() => setReturning(null)}><Text style={{ color: colors.primary }}>Cancelar</Text></Pressable>}
    </View>)}
    <Text style={[styles.label, { color: colors.text.primary }]}>Últimos aportes registrados</Text>
    {report.batches.map((batch) => <View key={batch.id} style={[styles.card, border]}>
      <Text style={[styles.label, { color: colors.text.primary }]}>{batch.game_name} · {batch.entry_count} jugadas</Text>
      <Text style={{ color: colors.text.secondary }}>{batch.organizer} · {money(batch.amount, batch.currency)} · Ref. {batch.cash_reference}</Text>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 12 }, title: { fontSize: 22, fontWeight: "900" }, label: { fontSize: 15, fontWeight: "800" },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 }, input: { borderWidth: 1, borderRadius: 10, padding: 12 },
  button: { alignSelf: "flex-start", borderRadius: 10, padding: 12 }, buttonText: { color: "#FFFFFF", fontWeight: "800" },
});
