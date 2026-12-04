import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { supabase } from "../../lib/supabase";
import { darkColors, lightColors } from "../../theme/colors";
import CustomEmailEditor from "./CustomEmailEditor";

type Mail = { id: string; kind: string; subject: string | null; username: string; game_name: string | null;
  status: string; last_error: string | null; recipient_email: string | null; created_at: string | null };
type Automation = { enabled: boolean; last_error: string | null; counts: Record<string, number>; recent: Mail[] };
type Diagnostics = { cron_enabled: boolean; vault_ready: boolean;
  last_run?: { status: string; at: string; message?: string };
  latest_http?: { status: number; timed_out: boolean } };
type Prize = { id: string; username: string; game_name: string; amount: number; paid: boolean; paid_at: string | null };
type Payout = { id: string; username: string; game_name: string; prize_amount: number; destination: string; holder: string; status: string };
type PaymentSelection = { type: "prize" | "payout"; id: string };

const statuses: Record<string, string> = {
  pending: "Pendiente", sending: "En proceso", accepted: "Aceptado por el servicio",
  cancelled: "Cancelado", failed: "Falló", review: "Requiere revisión",
};
const kinds: Record<string, string> = {
  payment_approved: "Jugada aprobada", new_game: "Nueva fecha", winner: "Ganador",
  prize_paid: "Premio pagado", admin_entry: "Nueva jugada", custom: "Correo personalizado",
  hit_reward: "Meta de aciertos", payout_request: "Solicitud de cobro",
};
const money = (amount: number) => "ARS " + Number(amount).toLocaleString("es-AR");

export default function EmailAutomationPanel() {
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [automation, setAutomation] = useState<Automation | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [prizes, setPrizes] = useState<Prize[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [payment, setPayment] = useState<PaymentSelection | null>(null);
  const [reference, setReference] = useState("");
  const [visiblePrizes, setVisiblePrizes] = useState(10);
  const [visiblePayouts, setVisiblePayouts] = useState(10);
  const [expandedMail, setExpandedMail] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mail, diagnostics, prizes, payouts] = await Promise.all([
        supabase.rpc("email_automation_admin"),
        supabase.rpc("email_delivery_diagnostics"),
        supabase.rpc("online_prizes_admin"),
        supabase.rpc("staff_winner_payouts"),
      ]);
      setErrors([mail.error, diagnostics.error, prizes.error, payouts.error].flatMap((error) => error ? [error.message] : []));
      if (!mail.error) setAutomation(mail.data);
      if (!diagnostics.error) setDiagnostics(diagnostics.data);
      if (!prizes.error) setPrizes(prizes.data ?? []);
      if (!payouts.error) setPayouts(payouts.data ?? []);
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const toggleAutomation = async () => {
    if (!automation || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("set_email_automation_enabled", { turn_on: !automation.enabled });
      if (error) setErrors([error.message]);
      else await load();
    } finally {
      setBusy(false);
    }
  };

  const confirmPayment = async () => {
    if (!payment || busy || (payment.type === "payout" && reference.trim().length < 3)) return;
    setBusy(true);
    try {
      const { error } = payment.type === "payout"
        ? await supabase.rpc("mark_winner_payout_paid", { target_request_id: payment.id, transfer_reference: reference.trim() })
        : await supabase.rpc("mark_online_prize_paid", { target_winner_id: payment.id });
      if (error) setErrors([error.message]);
      else { setPayment(null); await load(); }
    } finally {
      setBusy(false);
    }
  };

  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  const text = { color: colors.text.primary };
  const muted = { color: colors.text.secondary };
  const title = [styles.title, text];
  const action = (label: string, onPress: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.action}>
      <Text style={{ color: disabled ? colors.text.secondary : colors.primary, fontWeight: "800" }}>{label}</Text>
    </Pressable>
  );
  const paymentActions = (type: PaymentSelection["type"], id: string) => payment?.id === id && payment.type === type ? <>
    {type === "payout" && <TextInput accessibilityLabel="Referencia de transferencia" placeholder="Referencia de transferencia"
      placeholderTextColor={colors.text.secondary} value={reference} onChangeText={setReference} style={[card, text]} />}
    {action("Confirmar que ya realicé la transferencia", () => void confirmPayment(), busy || (type === "payout" && reference.trim().length < 3))}
    {action("Cancelar", () => setPayment(null), busy)}
  </> : action("Registrar transferencia realizada", () => { setReference(""); setPayment({ id, type }); }, busy);

  return <View style={styles.panel}>
    <Text style={title}>Correos automáticos</Text>
    {action(editing ? "Cerrar editor" : "Correo personalizado", () => setEditing(!editing))}
    {editing && <CustomEmailEditor onQueued={load} />}
    {loading && <ActivityIndicator color={colors.primary} />}
    {errors.map((error, index) => <Text key={index} accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>)}
    {action("Actualizar", () => void load(), loading)}
    {automation && <View style={card}>
      <Text style={title}>{automation.enabled ? "Correos activos" : "Correos pausados"}</Text>
      <Text style={muted}>Avisos automáticos al ganador y por metas de 59 y 155 aciertos.</Text>
      {automation.last_error && <Text style={{ color: colors.danger }}>{automation.last_error}</Text>}
      {action(automation.enabled ? "Pausar correos" : "Activar correos", () => void toggleAutomation(), busy)}
      {Object.entries(automation.counts ?? {}).map(([status, count]) => <Text key={status} style={muted}>{statuses[status] ?? status} · {count}</Text>)}
    </View>}
    {diagnostics && <View style={card}>
      <Text style={title}>Diagnóstico de envíos</Text>
      <Text style={muted}>Proceso automático · {diagnostics.cron_enabled ? "Activo" : "Pausado o sin configurar"}</Text>
      <Text style={muted}>Conexión con el servicio · {diagnostics.vault_ready ? "Configurada" : "Faltan datos en Vault"}</Text>
      <Text style={muted}>Última ejecución · {diagnostics.last_run?.status ?? "Sin registros"}
        {diagnostics.last_run?.at ? " · " + new Date(diagnostics.last_run.at).toLocaleString("es-AR") : ""}</Text>
      {diagnostics.last_run?.status === "failed" && <Text style={{ color: colors.danger }}>{diagnostics.last_run.message}</Text>}
      {diagnostics.latest_http && <Text style={muted}>Última respuesta · HTTP {diagnostics.latest_http.status}
        {diagnostics.latest_http.timed_out ? " · Tiempo agotado" : ""}</Text>}
    </View>}

    <Text style={title}>Solicitudes de cobro</Text>
    {!loading && !payouts.length && <Text style={muted}>Todavía no hay solicitudes de cobro.</Text>}
    {payouts.slice(0, visiblePayouts).map((item) => <View key={item.id} style={card}>
      <Text style={text}>@{item.username} · {item.game_name} · {money(item.prize_amount)}</Text>
      <Text style={muted}>Alias / CVU / CBU · {item.destination}</Text>
      <Text style={muted}>Titular · {item.holder}</Text>
      {item.status === "paid" ? <Text style={muted}>Pago registrado</Text> : paymentActions("payout", item.id)}
    </View>)}
    {payouts.length > visiblePayouts && action("Ver más solicitudes", () => setVisiblePayouts((count) => count + 10))}

    <Text style={title}>Premios de jugadores registrados</Text>
    {!loading && !prizes.length && <Text style={muted}>Todavía no hay premios registrados.</Text>}
    {prizes.slice(0, visiblePrizes).map((item) => <View key={item.id} style={card}>
      <Text style={text}>@{item.username} · {item.game_name} · {money(item.amount)}</Text>
      {item.paid ? <Text style={muted}>Pago registrado {item.paid_at ? new Date(item.paid_at).toLocaleDateString("es-AR") : ""}</Text> : paymentActions("prize", item.id)}
    </View>)}
    {prizes.length > visiblePrizes && action("Ver más premios", () => setVisiblePrizes((count) => count + 10))}

    <Text style={title}>Últimos correos</Text>
    {automation?.recent.length === 0 && <Text style={muted}>Todavía no hay mensajes en la cola.</Text>}
    {automation?.recent.map((item) => <View key={item.id} style={card}>
      {action((item.subject || kinds[item.kind] || item.kind) + " · @" + item.username, () => setExpandedMail((id) => id === item.id ? null : item.id))}
      <Text style={muted}>{item.game_name ? item.game_name + " · " : ""}{statuses[item.status] ?? item.status}</Text>
      {item.last_error && <Text style={{ color: colors.danger }}>{item.last_error}</Text>}
      {expandedMail === item.id && <>
        <Text style={muted}>{item.recipient_email ?? "Destinatario registrado"}</Text>
        {item.created_at && <Text style={muted}>{new Date(item.created_at).toLocaleString("es-AR")}</Text>}
      </>}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 16 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  title: { fontSize: 20, fontWeight: "800" },
  action: { paddingVertical: 5, alignSelf: "flex-start" },
});
