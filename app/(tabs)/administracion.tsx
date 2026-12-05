import AdminNavigation, { type AdminSection } from "../../components/admin/AdminNavigation";
import SponsoredEntriesPanel from "../../components/admin/SponsoredEntriesPanel";
import RegisteredUsersPanel from "../../components/admin/RegisteredUsersPanel";
import EmailAutomationPanel from "../../components/admin/EmailAutomationPanel";
import DeleteUserPlaysPanel from "../../components/admin/DeleteUserPlaysPanel";
import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { supabase } from "../../lib/supabase";
import { useStaffRole } from "../../lib/useStaffRole";
import { useAppAppearance } from "../../lib/appearance";
import { darkColors, lightColors } from "../../theme/colors";

type DoubleLimitGame = { id: string; name: string; status: string; game_type: string; archived_at: string | null; double_chance_limit: number };

function parseDoubleLimit(value: string) {
  const limit = Number(value.trim());
  return /^[0-9]+$/.test(value.trim()) && Number.isSafeInteger(limit) && limit <= 2147483647 ? limit : null;
}

type MinorProfile = { username: string | null; full_name: string | null; birth_date: string | null };
type MinorRegistration = { user_id: string; created_at: string; profiles: MinorProfile | MinorProfile[] | null };
type IdentityRequest = { id: string; user_id: string; file_path: string; created_at: string };
type Feedback = { id: string; user_id: string; kind: string; message: string; file_paths: string[]; created_at: string };
type RewardClaim = { id: string; user_id: string; amount: number; created_at: string; milestone: number; reward_type: "cash" | "jacket"; team: { name: string } | null };
type TransferAccount = { id: string; label: string; alias: string | null; cbu: string | null; holder: string | null; active: boolean };
type PaymentPlayer = { username: string | null };
type PaymentParticipation = { entry_number: number; user_id: string; prode_games: { name: string } | { name: string }[] | null;
  profiles: PaymentPlayer | PaymentPlayer[] | null };
type Payment = {
  id: string;
  amount: number;
  currency: string;
  status: string;
  participations: PaymentParticipation | PaymentParticipation[] | null;
};
type CatalogMatch = { id: string; competition_id: string; competition: string; round: string;
  home: string; away: string; kickoff_at: string };
const argentinaKickoff = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const normalizeMatchSearch = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");
type ReviewGame = { name: string; entry_fee: number; game_type: string };
type ReviewPayment = { status: string; amount: number; payment_receipts: { file_url: string }[] };
type ReviewItem = { entry_number: number; id: string; user_id: string; status: string; submitted_at: string | null;
  profiles: PaymentPlayer | PaymentPlayer[] | null;
  prode_games: ReviewGame | ReviewGame[] | null; payments: ReviewPayment | ReviewPayment[] | null };
type TeamName = { name: string };
type ReviewMatch = { home_team: TeamName | TeamName[] | null; away_team: TeamName | TeamName[] | null };
type ReviewPrediction = { prediction: string; secondary_prediction: string | null;
  matches: ReviewMatch | ReviewMatch[] | null };
const one = <T,>(value: T | T[] | null): T | null => Array.isArray(value) ? value[0] ?? null : value;

export default function AdministracionScreen() {
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const { role, loading: checkingRole } = useStaffRole();
  const [minors, setMinors] = useState<MinorRegistration[]>([]);
  const [identities, setIdentities] = useState<IdentityRequest[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [rewardClaims, setRewardClaims] = useState<RewardClaim[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [selectedReview, setSelectedReview] = useState<string | null>(null);
  const [reviewPredictions, setReviewPredictions] = useState<ReviewPrediction[]>([]);
  const [games, setGames] = useState<(DoubleLimitGame & { entry_fee: number; currency: string; house_percentage: number; transfer_account_id: string | null; sponsored_entry_count: number; closes_at: string })[]>([]);
  const [doubleLimitDraft, setDoubleLimitDraft] = useState<{ gameId: string; value: string } | null>(null);
  const [savedDoubleLimit, setSavedDoubleLimit] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; name: string } | null>(null);
  const [accounts, setAccounts] = useState<TransferAccount[]>([]);
  const [selectedGameId, setSelectedGameId] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [housePercentage, setHousePercentage] = useState("25");
  const [expressHousePercentage, setExpressHousePercentage] = useState("25");
  const [accountLabel, setAccountLabel] = useState("");
  const [accountAlias, setAccountAlias] = useState("");
  const [accountCbu, setAccountCbu] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [players, setPlayers] = useState<{ id: string; username: string | null; role: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<AdminSection>("resumen");
  const [catalog, setCatalog] = useState<CatalogMatch[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [showChosen, setShowChosen] = useState(false);
  const [expressName, setExpressName] = useState("");
  const [expressDescription, setExpressDescription] = useState("");
  const [expressFee, setExpressFee] = useState("");
  const [expressDoubleLimit, setExpressDoubleLimit] = useState("");
  const [argentinaFee, setArgentinaFee] = useState("");
  const [matchQuery, setMatchQuery] = useState("");
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const load = useCallback(async () => {
    if (!role) return;
    setBusy(true);
    setError(null);
    try {
      const [paymentResult, gameResult, profileResult, reviewResult, identityResult, feedbackResult, rewardResult, accountResult, minorResult] = await Promise.all([
        supabase.from("payments")
          .select("id, amount, currency, status, participations(entry_number,user_id, profiles!participations_user_id_fkey(username), prode_games(name))")
          .order("created_at", { ascending: false }).limit(100),
        supabase.from("prode_games").select("id, name, status,game_type,entry_fee,currency,house_percentage,transfer_account_id,archived_at,double_chance_limit,sponsored_entry_count,closes_at")
          .order("created_at", { ascending: false }).limit(30),
        supabase.from("profiles").select("id, username, role")
          .order("created_at", { ascending: false }).limit(500),
        supabase.from("participations")
          .select("id, entry_number, user_id, status, submitted_at, profiles!participations_user_id_fkey(username), prode_games(name,entry_fee,game_type), payments(status,amount,payment_receipts(file_url))")
          .eq("status", "payment_under_review").order("submitted_at", { ascending: false }).limit(100),
        supabase.from("identity_requests").select("id,user_id,file_path,created_at").eq("status", "pending").order("created_at", { ascending: false }),
        supabase.from("user_feedback").select("id,user_id,kind,message,file_paths,created_at").eq("status", "pending").order("created_at", { ascending: false }),
        supabase.from("reward_claims").select("id,user_id,amount,created_at,milestone,reward_type,team:teams!reward_claims_team_id_fkey(name)").eq("status", "pending").in("milestone", [155, 200]).order("created_at", { ascending: false }),
        supabase.from("transfer_accounts").select("id,label,alias,cbu,holder,active").eq("active", true).order("created_at", { ascending: false }),
        supabase.from("minor_registration_alerts").select("user_id,created_at,profiles!minor_registration_alerts_user_id_fkey(username,full_name,birth_date)").is("reviewed_at", null).order("created_at", { ascending: false }).limit(100),
      ]);
      if (paymentResult.error) throw paymentResult.error;
      if (gameResult.error) throw gameResult.error;
      if (profileResult.error) throw profileResult.error;
      if (reviewResult.error) throw reviewResult.error;
      if (identityResult.error) throw identityResult.error;
      if (feedbackResult.error) throw feedbackResult.error;
      if (rewardResult.error) throw rewardResult.error;
      if (accountResult.error) throw accountResult.error;
      if (minorResult.error) throw minorResult.error;
      setMinors((minorResult.data ?? []) as unknown as MinorRegistration[]);
      setIdentities(identityResult.data ?? []);
      setFeedback(feedbackResult.data ?? []);
      setRewardClaims((rewardResult.data ?? []).map((claim) => ({ ...claim, team: one(claim.team) })));
      setPayments((paymentResult.data ?? []) as unknown as Payment[]);
      setGames(gameResult.data ?? []);
      setAccounts(accountResult.data ?? []);
      const argentinaGames = (gameResult.data ?? []).filter((game) => game.game_type === "automatic" && ["draft", "open"].includes(game.status) && !game.archived_at);
      setSelectedGameId((current) => !current || !argentinaGames.some((game) => game.id === current) ? argentinaGames[0]?.id ?? "" : current);
      setPlayers(profileResult.data ?? []);
      setReviewItems(((reviewResult.data ?? []) as unknown as ReviewItem[]).filter((item) => {
        const game = one(item.prode_games);
        return Number(game?.entry_fee) > 0
          && one(item.payments)?.status === "uploaded";
      }));
    } catch (caught) {
      setError(caught && typeof caught === "object" && "message" in caught
        ? String(caught.message) : "No se pudo cargar el panel.");
    } finally {
      setBusy(false);
    }
  }, [role]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const archiveGame = async (id: string) => {
    setBusy(true); setError(null);
    const { error: archiveError } = await supabase.rpc("archive_prode_game", { target_game_id: id });
    if (archiveError) { setError(archiveError.message); setBusy(false); }
    else await load();
  };

  const changeRole = async (id: string, nextRole: "player" | "admin") => {
    setBusy(true);
    setError(null);
    const { error: requestError } = await supabase.rpc("set_staff_role", { target_id: id, new_role: nextRole });
    if (requestError) {
      setError(requestError.message);
      setBusy(false);
    } else {
      await load();
    }
  };

  const loadCatalog = async () => {
    setLoadingCatalog(true);
    setError(null);
    const { data, error: catalogError } = await supabase.functions.invoke("express-catalog", { body: {} });
    if (catalogError || data?.error) setError(data?.error ?? catalogError?.message ?? "No se pudo consultar Promiedos.");
    else setCatalog(data?.matches ?? []);
    setLoadingCatalog(false);
  };

  const selectedExpressDoubleLimit = expressDoubleLimit.trim() === "" ? Math.min(2, chosen.length) : parseDoubleLimit(expressDoubleLimit);
  const expressDoubleLimitValid = selectedExpressDoubleLimit !== null && selectedExpressDoubleLimit <= chosen.length;
  const publishExpress = async () => {
    if (selectedExpressDoubleLimit === null || selectedExpressDoubleLimit > chosen.length) {
      setError("Elegí un límite de dobles entre cero y la cantidad de partidos.");
      return;
    }
    const fee = Number(expressFee.replace(",", "."));
    const house = Number(expressHousePercentage.replace(",", "."));
    if (chosen.length < 1 || !expressName.trim() || !Number.isFinite(fee) || fee <= 0 || !selectedAccountId || !Number.isFinite(house) || house < 0 || house > 100) {
      Alert.alert("Faltan datos", "Ingresá nombre, precio, cuenta, comisión entre 0 y 100 y al menos un partido.");
      return;
    }
    setBusy(true);
    setError(null);
    const { data: prepared, error: prepareError } = await supabase.functions.invoke("express-catalog", {
      body: { action: "prepare", provider_ids: chosen },
    });
    if (prepareError || prepared?.error || prepared?.match_ids?.length !== chosen.length) {
      setError(prepared?.error ?? prepareError?.message ?? "No se pudieron verificar los partidos elegidos.");
      setBusy(false);
      return;
    }
    const { error: publishError } = await supabase.rpc("create_paid_express_with_account", {
      game_name: expressName.trim(), game_description: expressDescription.trim(),
      selected_match_ids: prepared.match_ids, fee, account_id: selectedAccountId, new_house_percentage: house,
      new_double_limit: selectedExpressDoubleLimit,
    });
    if (publishError) setError(publishError.message);
    else {
      setChosen([]);
      setShowChosen(false);
      setMatchQuery("");
      setExpressName("");
      setExpressDescription("");
      setExpressFee("");
      setExpressDoubleLimit("");
      setSection("prodes");
      Alert.alert("Prode Express publicado", "Ya está disponible para los jugadores.");
      await load();
    }
    setBusy(false);
  };

  const openReview = async (id: string) => {
    if (selectedReview === id) { setSelectedReview(null); return; }
    setError(null);
    const { data, error: detailError } = await supabase.from("predictions")
      .select("prediction, secondary_prediction, matches(home_team:teams!matches_home_team_id_fkey(name), away_team:teams!matches_away_team_id_fkey(name))")
      .eq("participation_id", id);
    if (detailError) { setError(detailError.message); return; }
    setReviewPredictions((data ?? []) as unknown as ReviewPrediction[]);
    setSelectedReview(id);
  };

  const reviewExpress = async (id: string, approve: boolean) => {
    setBusy(true);
    setError(null);
    const { error: reviewError } = await supabase.rpc("review_paid_prode", {
      target_participation_id: id, approve,
    });
    if (reviewError) setError(reviewError.message);
    else { setSelectedReview(null); await load(); }
    setBusy(false);
  };

  const reviewIdentity = async (id: string, approve: boolean) => {
    setBusy(true);
    const { error: requestError } = await supabase.rpc("review_identity_request", { target_id: id, approve });
    if (requestError) setError(requestError.message); else await load();
    setBusy(false);
  };
  const markFeedback = async (id: string) => {
    setBusy(true);
    const { error: requestError } = await supabase.rpc("resolve_user_feedback", { target_id: id });
    if (requestError) setError(requestError.message); else await load();
    setBusy(false);
  };
  const markCashPaid = async (id: string) => {
    setBusy(true);
    const { error: requestError } = await supabase.rpc("review_cash_reward", { target_id: id });
    if (requestError) setError(requestError.message); else await load();
    setBusy(false);
  };
  const markJacketDelivered = async (id: string) => {
    setBusy(true);
    const { error: requestError } = await supabase.rpc("review_jacket_reward", { target_id: id });
    if (requestError) setError(requestError.message); else await load();
    setBusy(false);
  };
  const reviewMinor = async (userId: string) => {
    setBusy(true);
    setError(null);
    try {
      const { error } = await supabase.rpc("review_minor_registration_alert", { target_user_id: userId });
      if (error) setError(error.message);
      else setMinors((current) => current.filter((item) => item.user_id !== userId));
    } finally {
      setBusy(false);
    }
  };

  const openPrivateFile = async (bucket: string, path: string) => {
    const { data, error: linkError } = await supabase.storage.from(bucket).createSignedUrl(path, 60);
    if (linkError || !data?.signedUrl) { setError(linkError?.message ?? "No pudimos abrir el adjunto."); return; }
    await Linking.openURL(data.signedUrl);
  };

  const saveDoubleLimit = async (game: DoubleLimitGame, limit: number) => {
    setBusy(true); setError(null); setSavedDoubleLimit(null);
    try {
      const { error: settingsError } = await supabase.rpc("set_prode_double_chance_limit", {
        target_game_id: game.id, new_double_limit: limit,
      });
      if (settingsError) throw settingsError;
      setGames((current) => current.map((item) => item.id === game.id ? { ...item, double_chance_limit: limit } : item));
      setDoubleLimitDraft(null);
      setSavedDoubleLimit(game.id);
    } catch (caught) {
      setError(caught && typeof caught === "object" && "message" in caught ? String(caught.message) : "No se pudo guardar el límite de dobles.");
    } finally { setBusy(false); }
  };

  const saveArgentinaPayment = async () => {
    const fee = Number(argentinaFee.replace(",", "."));
    const house = Number(housePercentage.replace(",", "."));
    if (!selectedGameId || !Number.isFinite(fee) || fee <= 0 || !selectedAccountId || !Number.isFinite(house) || house < 0 || house > 100) {
      Alert.alert("Faltan datos", "Elegí la fecha y cuenta, ingresá un precio y una comisión entre 0 y 100."); return;
    }
    setBusy(true); setError(null);
    const { error: settingsError } = await supabase.rpc("configure_argentina_game", {
      target_game_id: selectedGameId, new_fee: fee, account_id: selectedAccountId, new_house_percentage: house,
    });
    if (settingsError) setError(settingsError.message);
    else { Alert.alert("Configuración guardada", "Se aplicará a próximas fechas y a la actual si todavía nadie jugó."); await load(); }
    setBusy(false);
  };

  const saveTransferAccount = async () => {
    if (!accountLabel.trim() || (!accountAlias.trim() && !accountCbu.trim())) {
      Alert.alert("Faltan datos", "Poné un nombre y un alias o CVU/CBU para la cuenta."); return;
    }
    setBusy(true);
    const { error: accountError } = await supabase.from("transfer_accounts").insert({
      label: accountLabel.trim(), alias: accountAlias.trim() || null, cbu: accountCbu.replace(/\s/g, "") || null,
      holder: accountHolder.trim() || null,
    });
    if (accountError) setError(accountError.message);
    else { setAccountLabel(""); setAccountAlias(""); setAccountCbu(""); setAccountHolder(""); await load(); }
    setBusy(false);
  };

  const settleGame = async (gameId: string, gameName: string) => {
    Alert.alert("Calcular ganadores", `Se repartirán entre los máximos aciertos el pozo menos la comisión guardada para ${gameName}.`, [
      { text: "Cancelar", style: "cancel" }, { text: "Calcular", onPress: async () => {
        setBusy(true);
        const { data, error: settleError } = await supabase.rpc("settle_prode_game", { target_game_id: gameId });
        if (settleError) setError(settleError.message);
        else Alert.alert("Ganadores notificados", `Se registraron ${data ?? 0} premios.`);
        setBusy(false);
      } },
    ]);
  };

  const openReceipt = async (path: string) => {
    const { data, error: receiptError } = await supabase.storage.from("prode-receipts")
      .createSignedUrl(path, 60);
    if (receiptError || !data?.signedUrl) { setError(receiptError?.message ?? "No se pudo abrir el comprobante."); return; }
    await Linking.openURL(data.signedUrl);
  };

  if (checkingRole) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  if (!role) return <View style={[styles.center, { backgroundColor: colors.background }]}>
    <Ionicons name="lock-closed-outline" size={36} color={colors.text.secondary} />
    <Text style={{ color: colors.text.primary }}>Esta sección requiere acceso de administración.</Text>
    <Pressable onPress={() => router.replace("/(tabs)")}><Text style={{ color: colors.primary }}>Volver al inicio</Text></Pressable>
  </View>;

  const matches = players.filter((player) => player.username?.toLowerCase().includes(query.trim().toLowerCase()));
  const matchTerms = normalizeMatchSearch(matchQuery.trim()).split(/\s+/).filter(Boolean);
  const searchingMatches = matchTerms.length > 0;
  const visibleMatches = catalog.filter((match) => {
    const label = normalizeMatchSearch(`${match.home} ${match.away} ${match.competition} ${match.round}`);
    return matchTerms.every((term) => label.includes(term));
  });
  const catalogById = new Map(catalog.map((match) => [match.id, match]));
  const selectedMatches = chosen.map((id) => ({ id, match: catalogById.get(id) }))
    .sort((a, b) => (a.match ? Date.parse(a.match.kickoff_at) : Infinity)
      - (b.match ? Date.parse(b.match.kickoff_at) : Infinity));
  const rounds = new Map<string, { name: string; round: string; ids: string[] }>();
  for (const match of catalog) {
    const key = `${match.competition_id}:${match.round}`;
    const group = rounds.get(key) ?? { name: match.competition, round: match.round, ids: [] };
    group.ids.push(match.id);
    rounds.set(key, group);
  }
  const visibleRounds = [...rounds.entries()].filter(([, group]) => {
    const label = normalizeMatchSearch(`${group.name} ${group.round}`);
    return matchTerms.every((term) => label.includes(term));
  });

  const renderDoubleLimit = (game: DoubleLimitGame) => {
    const value = doubleLimitDraft?.gameId === game.id ? doubleLimitDraft.value : String(game.double_chance_limit);
    const limit = parseDoubleLimit(value);
    const editable = !game.archived_at && ["automatic", "express"].includes(game.game_type)
      && ["draft", "open"].includes(game.status);
    return <View style={{ gap: 8 }}>
      <Text style={[styles.itemName, { color: colors.text.primary }]}>Partidos con doble chance por jugada</Text>
      {editable ? <>
        <TextInput accessibilityLabel={"Límite de dobles de " + game.name} keyboardType="number-pad" editable={!busy}
          value={value} onChangeText={(next) => { setDoubleLimitDraft({ gameId: game.id, value: next }); setSavedDoubleLimit(null); }}
          style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
        <Text style={{ color: limit === null ? colors.danger : colors.text.secondary }}>
          {limit === null ? "Ingresá un número entero desde 0." : "Usá 0 para desactivar los dobles. El máximo es la cantidad de partidos."}
        </Text>
        <Pressable accessibilityRole="button" disabled={busy || limit === null || limit === game.double_chance_limit}
          onPress={() => { if (limit !== null) void saveDoubleLimit(game, limit); }}
          style={[styles.button, { backgroundColor: colors.primary, alignSelf: "flex-start", opacity: busy || limit === null || limit === game.double_chance_limit ? 0.5 : 1 }]}>
          <Text style={styles.buttonText}>Guardar límite de dobles</Text>
        </Pressable>
        {savedDoubleLimit === game.id && <Text accessibilityLiveRegion="polite" style={{ color: colors.primary }}>Límite guardado.</Text>}
      </> : <Text style={{ color: colors.text.secondary }}>{game.double_chance_limit}</Text>}
    </View>;
  };
  const selectedArgentinaGame = games.find((game) => game.id === selectedGameId && game.game_type === "automatic");
  const canPublishExpress = !busy && chosen.length > 0 && !!expressName.trim() && !!expressFee.trim() && !!selectedAccountId && expressDoubleLimitValid;

  const individualMatches = <>
    <Text style={[styles.heading, { color: colors.text.primary }]}>Partidos individuales</Text>
    {searchingMatches && visibleMatches.length === 0 && (
      <Text style={{ color: colors.text.secondary }}>No encontramos partidos para esa búsqueda.</Text>
    )}
    {visibleMatches.slice(0, 80).map((match) => {
      const selected = chosen.includes(match.id);
      return <Pressable key={match.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected }}
        onPress={() => {
          if (!selected && chosen.length >= 30) Alert.alert("Límite de partidos", "Un Prode Express admite hasta 30 partidos.");
          else setChosen((current) => selected ? current.filter((id) => id !== match.id) : [...current, match.id]);
        }}
        style={[styles.card, styles.playerRow, { backgroundColor: colors.surface, borderColor: selected ? colors.primary : colors.border }]}>
        <Ionicons name={selected ? "checkbox" : "square-outline"} color={colors.primary} size={23} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text.secondary, fontSize: 12 }}>{match.competition} · {match.round} · {argentinaKickoff.format(new Date(match.kickoff_at))} ARG</Text>
          <Text style={[styles.itemName, { color: colors.text.primary }]}>{match.home} vs. {match.away}</Text>
        </View>
        <Text style={{ color: colors.primary }}>{selected ? "Quitar" : "Agregar"}</Text>
      </Pressable>;
    })}
    {visibleMatches.length > 80 && <Text style={{ color: colors.text.secondary }}>Mostrando 80 partidos. Usá el buscador para encontrar otro.</Text>}
  </>;

  return <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}
    keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={busy} onRefresh={() => void load()} tintColor={colors.primary} />}>
    <AdminNavigation section={section} superadmin={role === "superadmin"}
      loading={busy} pendingPayments={reviewItems.length}
      pendingRequests={identities.length + feedback.length + rewardClaims.length}
      openGames={games.filter((game) => game.status === "open" && !game.archived_at).length}
      onSelect={(item) => { setSection(item); if (item === "express" && !catalog.length) void loadCatalog(); }} />
    {error ? <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
      <Text style={{ color: colors.danger }}>{error}</Text>
    </View> : null}

    {section === "correos" && <EmailAutomationPanel />}
    {section === "automaticos" && <SponsoredEntriesPanel games={games} onSaved={load} />}
    {section === "usuarios" && <RegisteredUsersPanel />}
    {section === "eliminar-jugadas" && <DeleteUserPlaysPanel />}
    {section === "presenciales" ? <>
      <Text style={[styles.heading, { color: colors.text.primary }]}>Jugadores presenciales</Text>
      <Text style={{ color: colors.text.secondary }}>Cargá pronósticos en papel y pagos en efectivo. Al guardar, la jugada se aprueba automáticamente.</Text>
      <Pressable onPress={() => router.push({ pathname: "/offline", params: { mode: "new" } })}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.itemName, { color: colors.text.primary }]}>Agregar nuevo participante →</Text>
        <Text style={{ color: colors.text.secondary }}>Guardá el apodo una vez y cargá su pronóstico.</Text>
      </Pressable>
      <Pressable onPress={() => router.push({ pathname: "/offline", params: { mode: "existing" } })}
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.itemName, { color: colors.text.primary }]}>Agregar pronóstico a jugador →</Text>
        <Text style={{ color: colors.text.secondary }}>Elegí un perfil guardado para una nueva fecha.</Text>
      </Pressable>
    </> : null}

    {section === "resumen" ? <>
    <View style={styles.stats}>
      <View style={[styles.card, styles.stat, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.number, { color: colors.primary }]}>{reviewItems.length + identities.length + feedback.length + rewardClaims.length}</Text>
        <Text style={{ color: colors.text.secondary }}>Solicitudes por revisar</Text>
      </View>
      <View style={[styles.card, styles.stat, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.number, { color: colors.primary }]}>{games.filter((game) => game.status === "open").length}</Text>
        <Text style={{ color: colors.text.secondary }}>Prodes abiertos</Text>
      </View>
    </View>
    {minors.length > 0 && <Pressable onPress={() => setSection("solicitudes")}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
      <Text style={{ color: colors.danger, fontWeight: "800" }}>Registros de menores de edad</Text>
      <Text style={{ color: colors.text.secondary }}>Hay {minors.length} avisos pendientes. Ver detalles en Solicitudes.</Text>
    </Pressable>}
    <Text style={[styles.heading, { color: colors.text.primary }]}>Para revisar</Text>
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.itemName, { color: colors.text.primary }]}>{reviewItems.length === 0 ? "No hay solicitudes por revisar" : `${reviewItems.length} solicitud${reviewItems.length === 1 ? "" : "es"} pendiente${reviewItems.length === 1 ? "" : "s"}`}</Text>
      <Text style={{ color: colors.text.secondary }}>Revisá los comprobantes y pronósticos antes de confirmar la participación.</Text>
      <Pressable onPress={() => setSection("pagos")}><Text style={{ color: colors.primary, fontWeight: "700" }}>Ver solicitudes →</Text></Pressable>
    </View>
    </> : null}

    {archiveTarget && <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
      <Text style={{ color: colors.text.primary, fontWeight: "800" }}>¿Quitar {archiveTarget.name} de la página?</Text>
      <Text style={{ color: colors.text.secondary }}>Podés quitarlo aunque esté en juego. Se bloquearán nuevas jugadas y pagos. Las jugadas, comprobantes y premios existentes se conservan para revisión y reclamos; esta acción no realiza devoluciones.</Text>
      <Pressable disabled={busy} onPress={async () => { await archiveGame(archiveTarget.id); setArchiveTarget(null); }} style={[styles.button, { backgroundColor: colors.danger }]}><Text style={styles.buttonText}>Confirmar eliminación</Text></Pressable>
      <Pressable disabled={busy} onPress={() => setArchiveTarget(null)}><Text style={{ color: colors.primary }}>Cancelar</Text></Pressable>
    </View>}
    {section === "prodes" ? <>
    <Text style={[styles.heading, { color: colors.text.primary }]}>Prodes recientes</Text>
    {games.length === 0 ? <Text style={{ color: colors.text.secondary }}>No hay prodes cargados.</Text> :
      games.map((game) => <View key={game.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.itemName, { color: colors.text.primary }]}>{game.name}</Text>
        <Text style={{ color: colors.text.secondary }}>Estado: {game.status === "open" ? "Abierto" : game.status === "closed" ? "Cerrado" : game.status}</Text>
        <Text style={{ color: colors.text.secondary }}>Entrada ARS {game.entry_fee} · casa {game.house_percentage ?? 25}%</Text>
        {renderDoubleLimit(game)}
        {!game.archived_at && <Pressable disabled={busy} onPress={() => {
          setSelectedGameId(game.id);
          setArchiveTarget(game);
        }} style={[styles.button, { backgroundColor: colors.danger, alignSelf: "flex-start" }]}><Text style={styles.buttonText}>Eliminar de la página</Text></Pressable>}
        {game.archived_at && <Text style={{ color: colors.text.secondary }}>Guardado en el historial</Text>}
        <Pressable
          onPress={() => router.push({ pathname: "/(tabs)/pronosticos", params: { gameId: game.id } })}
          style={[styles.button, { backgroundColor: colors.primary, alignSelf: "flex-start" }]}
        >
          <Text style={styles.buttonText}>Ver jugadas y pronósticos</Text>
        </Pressable>
        {["closed", "finished"].includes(game.status) && <Pressable disabled={busy} onPress={() => void settleGame(game.id, game.name)} style={[styles.button, { backgroundColor: colors.primary, alignSelf: "flex-start" }]}>
          <Text style={styles.buttonText}>Calcular y avisar ganadores</Text>
        </Pressable>}
      </View>)}
    </> : null}

    {section === "cuentas" ? <>
      <Text style={[styles.heading, { color: colors.text.primary }]}>Cuentas para transferencias</Text>
      <Text style={{ color: colors.text.secondary }}>Guardá las cuentas una sola vez y elegí una al configurar cada Prode. Solo se muestran a quienes estén participando.</Text>
      <TextInput placeholder="Nombre para identificarla (ej. Cuenta Brubank)" placeholderTextColor={colors.text.secondary}
        value={accountLabel} onChangeText={setAccountLabel}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <TextInput placeholder="Alias (opcional)" placeholderTextColor={colors.text.secondary}
        value={accountAlias} onChangeText={setAccountAlias} autoCapitalize="none"
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <TextInput placeholder="CVU o CBU (opcional)" placeholderTextColor={colors.text.secondary}
        value={accountCbu} onChangeText={setAccountCbu} keyboardType="number-pad"
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <TextInput placeholder="Titular (opcional)" placeholderTextColor={colors.text.secondary}
        value={accountHolder} onChangeText={setAccountHolder}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <Pressable disabled={busy} onPress={() => void saveTransferAccount()} style={[styles.button, { backgroundColor: colors.primary, alignItems: "center" }]}>
        <Text style={styles.buttonText}>Agregar cuenta</Text>
      </Pressable>
      {accounts.map((account) => <View key={account.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.itemName, { color: colors.text.primary }]}>{account.label}</Text>
        {account.alias ? <Text style={{ color: colors.text.secondary }}>Alias: {account.alias}</Text> : null}
        {account.cbu ? <Text style={{ color: colors.text.secondary }}>CVU/CBU: {account.cbu}</Text> : null}
        {account.holder ? <Text style={{ color: colors.text.secondary }}>Titular: {account.holder}</Text> : null}
      </View>)}
    </> : null}

    {section === "argentina" ? <>
      <Text style={[styles.heading, { color: colors.text.primary }]}>Configuración de Liga Argentina</Text>
      <Text style={{ color: colors.text.secondary }}>Elegí la fecha, la cuenta y el porcentaje que queda la casa. El resto del pozo se reparte entre los máximos aciertos.</Text>
      {games.filter((game) => game.game_type === "automatic" && ["draft", "open"].includes(game.status) && !game.archived_at).map((game) =>
        <Pressable key={game.id} onPress={() => { setSelectedGameId(game.id); setArgentinaFee(String(game.entry_fee || "")); setHousePercentage(String(game.house_percentage ?? 25)); setSelectedAccountId(game.transfer_account_id ?? ""); }}
          style={[styles.card, styles.playerRow, { backgroundColor: colors.surface, borderColor: selectedGameId === game.id ? colors.primary : colors.border }]}>
          <Ionicons name={selectedGameId === game.id ? "radio-button-on" : "radio-button-off"} size={21} color={colors.primary} />
          <Text style={{ color: colors.text.primary, flex: 1, fontWeight: "700" }}>{game.name}</Text>
          <Text style={{ color: colors.text.secondary }}>ARS {game.entry_fee}</Text>
        </Pressable>)}
      {selectedArgentinaGame && <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>{renderDoubleLimit(selectedArgentinaGame)}</View>}
      <TextInput placeholder="Precio de entrada (ARS)" keyboardType="decimal-pad" placeholderTextColor={colors.text.secondary}
        value={argentinaFee} onChangeText={setArgentinaFee}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <TextInput placeholder="Porcentaje que retiene la casa (por defecto 25)" keyboardType="decimal-pad" placeholderTextColor={colors.text.secondary}
        value={housePercentage} onChangeText={setHousePercentage}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <Text style={[styles.itemName, { color: colors.text.primary }]}>Cuenta para esta fecha</Text>
      {accounts.length === 0 ? <Text style={{ color: colors.text.secondary }}>Primero agregá una cuenta en la sección Cuentas.</Text> : accounts.map((account) =>
        <Pressable key={account.id} onPress={() => setSelectedAccountId(account.id)} style={[styles.card, styles.playerRow, { backgroundColor: colors.surface, borderColor: selectedAccountId === account.id ? colors.primary : colors.border }]}>
          <Ionicons name={selectedAccountId === account.id ? "radio-button-on" : "radio-button-off"} size={20} color={colors.primary} />
          <Text style={{ color: colors.text.primary, flex: 1, fontWeight: "700" }}>{account.label} · {account.alias ?? account.cbu}</Text>
        </Pressable>)}
      <Pressable disabled={busy} onPress={() => void saveArgentinaPayment()}
        style={[styles.button, { backgroundColor: colors.primary, alignItems: "center" }]}>
        <Text style={styles.buttonText}>Guardar configuración de esta fecha</Text>
      </Pressable>
    </> : null}

    {section === "express" ? <>
      <Text style={[styles.heading, { color: colors.text.primary }]}>Nuevo Prode Express</Text>
      <Text style={{ color: colors.text.secondary }}>Elegí partidos, la cuenta de cobro, el precio y la comisión de esta fecha. El cierre se calcula automáticamente 5 minutos antes del primer partido. Los horarios se muestran en hora argentina.</Text>
      <TextInput placeholder="Nombre, por ejemplo: Express del miércoles" placeholderTextColor={colors.text.secondary}
        value={expressName} onChangeText={setExpressName} maxLength={80}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <TextInput placeholder="Descripción que se verá debajo del nombre" placeholderTextColor={colors.text.secondary}
        value={expressDescription} onChangeText={setExpressDescription} maxLength={160}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <TextInput placeholder="Precio de entrada (ARS)" keyboardType="decimal-pad" placeholderTextColor={colors.text.secondary}
        value={expressFee} onChangeText={setExpressFee}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <TextInput placeholder="Porcentaje que retiene la casa (por defecto 25)" keyboardType="decimal-pad" placeholderTextColor={colors.text.secondary}
        value={expressHousePercentage} onChangeText={setExpressHousePercentage}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <Text style={[styles.itemName, { color: colors.text.primary }]}>Cuenta para este Prode Express</Text>
      {accounts.map((account) => <Pressable key={account.id} onPress={() => setSelectedAccountId(account.id)}
        style={[styles.card, styles.playerRow, { backgroundColor: colors.surface, borderColor: selectedAccountId === account.id ? colors.primary : colors.border }]}>
        <Ionicons name={selectedAccountId === account.id ? "radio-button-on" : "radio-button-off"} size={20} color={colors.primary} />
        <Text style={{ color: colors.text.primary, flex: 1, fontWeight: "700" }}>{account.label} · {account.alias ?? account.cbu}</Text>
      </Pressable>)}
      <TextInput accessibilityLabel="Buscar partidos para agregar de a uno"
        placeholder="Buscar por equipo, partido o competencia" placeholderTextColor={colors.text.secondary}
        value={matchQuery} onChangeText={setMatchQuery}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <View style={styles.playerRow}>
        <Text style={{ flex: 1, color: colors.text.primary, fontWeight: "700" }}>{chosen.length} partidos elegidos</Text>
        <Pressable onPress={() => void loadCatalog()} disabled={loadingCatalog}>
          <Text style={{ color: colors.primary }}>{loadingCatalog ? "Buscando…" : "Actualizar partidos"}</Text>
        </Pressable>
      </View>
      {loadingCatalog ? <ActivityIndicator color={colors.primary} /> : null}
      {!loadingCatalog && catalog.length === 0 ? <Text style={{ color: colors.text.secondary }}>No hay partidos disponibles para los próximos 7 días.</Text> : null}
      <View style={styles.matchListHeader}>
        <Text style={[styles.heading, styles.matchListTitle, { color: colors.text.primary }]}>Agregar fecha completa</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showChosen }}
          onPress={() => setShowChosen((current) => !current)}
          style={[styles.button, styles.chosenButton, { backgroundColor: colors.surface, borderColor: colors.primary }]}>
          <Text style={{ color: colors.primary, fontWeight: "800" }}>
            {showChosen ? "Ocultar partidos elegidos" : "Mostrar partidos elegidos"}
          </Text>
          <Ionicons name={showChosen ? "chevron-up" : "chevron-down"} size={17} color={colors.primary} />
        </Pressable>
      </View>
      {showChosen && <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {selectedMatches.length === 0 && <Text style={{ color: colors.text.secondary }}>Todavía no elegiste partidos.</Text>}
        {selectedMatches.map(({ id, match }) => <View key={id}
          style={[styles.playerRow, styles.chosenMatch, { borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.itemName, { color: colors.text.primary }]}>
              {match ? `${match.home} vs. ${match.away}` : "Partido fuera del catálogo"}
            </Text>
            {match && <Text style={{ color: colors.text.secondary }}>{argentinaKickoff.format(new Date(match.kickoff_at))} ARG</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={match ? `Quitar ${match.home} vs. ${match.away}` : "Quitar partido"}
            onPress={() => setChosen((current) => current.filter((chosenId) => chosenId !== id))}
            style={styles.removeMatch}>
            <Text style={{ color: colors.danger, fontWeight: "800" }}>Quitar</Text>
          </Pressable>
        </View>)}
      </View>}
      {searchingMatches && individualMatches}
      {catalog.length > 0 && (!searchingMatches || visibleRounds.length > 0) ? <>
        <Text style={{ color: colors.text.secondary }}>Incluye todos los partidos de esa competencia y fecha dentro de los próximos 7 días, aunque se jueguen en días distintos.</Text>
        {visibleRounds.slice(0, 40).map(([key, group]) => {
          const complete = group.ids.every((id) => chosen.includes(id));
          return <Pressable key={key} onPress={() => {
            const next = complete ? chosen.filter((id) => !group.ids.includes(id))
              : [...new Set([...chosen, ...group.ids])];
            if (next.length > 30) Alert.alert("Límite de partidos", "Un Prode Express admite hasta 30 partidos.");
            else setChosen(next);
          }}
            style={[styles.card, styles.playerRow, { backgroundColor: colors.surface, borderColor: complete ? colors.primary : colors.border }]}>
            <Ionicons name={complete ? "checkbox" : "add-circle-outline"} color={colors.primary} size={22} />
            <View style={{ flex: 1 }}><Text style={[styles.itemName, { color: colors.text.primary }]}>{group.name} · {group.round}</Text>
              <Text style={{ color: colors.text.secondary }}>{group.ids.length} partidos</Text></View>
            <Text style={{ color: colors.primary }}>{complete ? "Quitar" : "Agregar"}</Text>
          </Pressable>;
        })}
        {visibleRounds.length > 40 ? <Text style={{ color: colors.text.secondary }}>Buscá una competencia para ver más fechas.</Text> : null}
      </> : null}
      {!searchingMatches && individualMatches}
      <Text style={[styles.itemName, { color: colors.text.primary }]}>Partidos con doble chance por jugada</Text>
      <TextInput accessibilityLabel="Límite de dobles del Express" keyboardType="number-pad" editable={!busy}
        value={expressDoubleLimit} onChangeText={setExpressDoubleLimit} placeholder={String(Math.min(2, chosen.length))}
        placeholderTextColor={colors.text.secondary}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      <Text style={{ color: expressDoubleLimitValid ? colors.text.secondary : colors.danger }}>
        Elegí de 0 a {chosen.length} según los partidos seleccionados. Con 0 se desactivan los dobles.
      </Text>
      <Pressable accessibilityRole="button" disabled={!canPublishExpress} onPress={() => void publishExpress()}
        style={[styles.button, { backgroundColor: colors.primary, opacity: canPublishExpress ? 1 : 0.5, alignItems: "center", marginTop: 16 }]}>
        <Text style={styles.buttonText}>Publicar Prode Express</Text>
      </Pressable>
    </> : null}

    {section === "pagos" ? <>
    <Text style={[styles.heading, { color: colors.text.primary }]}>Pendientes de aprobación</Text>
    {reviewItems.length === 0 ? <Text style={{ color: colors.text.secondary }}>No hay pagos pendientes de revisión.</Text> : null}
    {reviewItems.map((item) => {
      const player = one(item.profiles) ?? players.find((candidate) => candidate.id === item.user_id);
      return <View key={item.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.itemName, { color: colors.text.primary }]}>{one(item.prode_games)?.name ?? "Prode Express"} · @{player?.username ?? "jugador"} · Jugada {item.entry_number}</Text>
        <Text style={{ color: colors.text.secondary }}>Enviado {item.submitted_at ? new Date(item.submitted_at).toLocaleString("es-AR") : "recientemente"} · ARS {one(item.payments)?.amount}</Text>
        <Pressable onPress={() => void openReview(item.id)}><Text style={{ color: colors.primary, fontWeight: "700" }}>{selectedReview === item.id ? "Ocultar pronósticos" : "Ver pronósticos"}</Text></Pressable>
        {one(item.payments)?.payment_receipts?.[0]?.file_url ? <Pressable onPress={() => void openReceipt(one(item.payments)!.payment_receipts[0].file_url)}>
          <Text style={{ color: colors.primary, fontWeight: "700" }}>Ver comprobante</Text>
        </Pressable> : null}
        {selectedReview === item.id ? <>
          {reviewPredictions.map((prediction, index) => <Text key={index} style={{ color: colors.text.primary }}>
            {one(one(prediction.matches)?.home_team ?? null)?.name ?? "Local"} vs. {one(one(prediction.matches)?.away_team ?? null)?.name ?? "Visitante"}: {prediction.prediction}{prediction.secondary_prediction ?? ""}
          </Text>)}
        </> : null}
          <View style={styles.playerRow}>
            <Pressable disabled={busy} onPress={() => void reviewExpress(item.id, true)} style={[styles.button, { backgroundColor: colors.primary }]}><Text style={styles.buttonText}>Aprobar</Text></Pressable>
            <Pressable disabled={busy} onPress={() => void reviewExpress(item.id, false)} style={[styles.button, { backgroundColor: colors.danger }]}><Text style={styles.buttonText}>Rechazar</Text></Pressable>
          </View>
      </View>;
    })}
    <Text style={[styles.heading, { color: colors.text.primary }]}>Pagos recientes</Text>
    {payments.length === 0 ? <Text style={{ color: colors.text.secondary }}>Todavía no hay pagos registrados.</Text> :
      payments.slice(0, 20).map((payment) => {
        const participation = one(payment.participations);
        const name = one(participation?.prode_games ?? null)?.name;
        const player = one(participation?.profiles ?? null) ?? players.find((item) => item.id === participation?.user_id);
        return <View key={payment.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.itemName, { color: colors.text.primary }]}>{name ?? "Prode"} · @{player?.username ?? "jugador"} · Jugada {participation?.entry_number}</Text>
          <Text style={{ color: colors.text.secondary }}>{payment.amount} {payment.currency} · {payment.status === "pending" ? "Esperando comprobante" : payment.status === "uploaded" ? "Pendiente de aprobación" : payment.status === "approved" ? "Aprobado" : payment.status === "rejected" ? "Rechazado" : payment.status}</Text>
        </View>;
      })}
    </> : null}

    {section === "solicitudes" ? <>
      <Text style={[styles.heading, { color: colors.text.primary }]}>Registros de menores de edad</Text>
      <Text style={{ color: colors.text.secondary }}>Avisos pendientes de personas que eran menores de 18 años al registrarse.</Text>
      {minors.length === 0 && <Text style={{ color: colors.text.secondary }}>No hay avisos de menores pendientes.</Text>}
      {minors.map((item) => {
        const person = one(item.profiles);
        return <View key={item.user_id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.danger }]}>
          <Text style={{ color: colors.text.primary, fontWeight: "800" }}>@{person?.username ?? "jugador"}</Text>
          <Text style={{ color: colors.text.primary }}>{person?.full_name ?? "Nombre sin cargar"}</Text>
          <Text style={{ color: colors.text.secondary }}>Nacimiento: {person?.birth_date?.split("-").reverse().join("/") ?? "Sin fecha"}</Text>
          <Text style={{ color: colors.text.secondary }}>Registro: {new Date(item.created_at).toLocaleString("es-AR")}</Text>
          <Pressable disabled={busy} onPress={() => void reviewMinor(item.user_id)}>
            <Text style={{ color: colors.primary, fontWeight: "700" }}>Marcar aviso como revisado</Text>
          </Pressable>
        </View>;
      })}
      <Text style={[styles.heading, { color: colors.text.primary }]}>Verificaciones de identidad ({identities.length})</Text>
      {identities.map((item) => <View key={item.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text.primary, fontWeight: "800" }}>@{players.find((player) => player.id === item.user_id)?.username ?? "jugador"}</Text>
        <Pressable onPress={() => void openPrivateFile("identity-documents", item.file_path)}><Text style={{ color: colors.primary }}>Ver DNI privado</Text></Pressable>
        <View style={styles.playerRow}>
          <Pressable disabled={busy} onPress={() => void reviewIdentity(item.id, true)} style={[styles.button, { backgroundColor: colors.primary }]}><Text style={styles.buttonText}>Verificar</Text></Pressable>
          <Pressable disabled={busy} onPress={() => void reviewIdentity(item.id, false)} style={[styles.button, { backgroundColor: colors.danger }]}><Text style={styles.buttonText}>Rechazar</Text></Pressable>
        </View>
      </View>)}
      <Text style={[styles.heading, { color: colors.text.primary }]}>Reclamos y sugerencias ({feedback.length})</Text>
      {feedback.map((item) => <View key={item.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.itemName, { color: colors.text.primary }]}>{item.kind === "claim" ? "Reclamo" : "Sugerencia"} · @{players.find((player) => player.id === item.user_id)?.username ?? "jugador"}</Text>
        <Text style={{ color: colors.text.primary }}>{item.message}</Text>
        {item.file_paths.map((path, index) => <Pressable key={path} onPress={() => void openPrivateFile("user-claims", path)}><Text style={{ color: colors.primary }}>Ver adjunto {index + 1}</Text></Pressable>)}
        <Pressable disabled={busy} onPress={() => void markFeedback(item.id)} style={[styles.button, { backgroundColor: colors.primary, alignSelf: "flex-start" }]}><Text style={styles.buttonText}>Marcar resuelto</Text></Pressable>
      </View>)}
      <Text style={[styles.heading, { color: colors.text.primary }]}>Premios pendientes ({rewardClaims.length})</Text>
      {rewardClaims.map((item) => {
        const isJacket = item.reward_type === "jacket";
        return <View key={item.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.itemName, { color: colors.text.primary }]}>
            @{players.find((player) => player.id === item.user_id)?.username ?? "jugador"} ·
            {isJacket ? ` Campera personalizada · ${item.team?.name ?? "club sin elegir"} · 200 aciertos` : ` ARS ${item.amount} · ${item.milestone} aciertos`}
          </Text>
          <Pressable disabled={busy} onPress={() => Alert.alert(
            isJacket ? "Confirmar entrega" : "Confirmar pago",
            isJacket ? "Marcá la campera como entregada cuando ya se la hayas dado al jugador." : "Marcá el premio como pagado solo después de transferirlo.",
            [{ text: "Cancelar", style: "cancel" }, { text: isJacket ? "Ya entregué" : "Ya transferí",
              onPress: () => void (isJacket ? markJacketDelivered(item.id) : markCashPaid(item.id)) }],
          )} style={[styles.button, { backgroundColor: colors.primary, alignSelf: "flex-start" }]}>
            <Text style={styles.buttonText}>{isJacket ? "Marcar entregada" : "Marcar pagado"}</Text>
          </Pressable>
        </View>;
      })}
    </> : null}

    {role === "superadmin" && section === "equipo" ? <>
      <Text style={[styles.heading, { color: colors.text.primary }]}>Permisos del equipo</Text>
      <Text style={{ color: colors.text.secondary }}>Buscá por apodo y asigná el rol de admin. El superadmin se habilita inicialmente desde Supabase.</Text>
      <TextInput placeholder="Buscar apodo" placeholderTextColor={colors.text.secondary} value={query} onChangeText={setQuery}
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text.primary, borderColor: colors.border }]} />
      {query.trim() ? matches.slice(0, 20).map((player) => <View key={player.id} style={[styles.card, styles.playerRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={{ flex: 1 }}><Text style={[styles.itemName, { color: colors.text.primary }]}>@{player.username ?? "sin apodo"}</Text>
          <Text style={{ color: colors.text.secondary }}>{player.role}</Text></View>
        {player.role !== "superadmin" ? <Pressable disabled={busy} onPress={() => void changeRole(player.id, player.role === "admin" ? "player" : "admin")}
          style={[styles.button, { backgroundColor: colors.primary, opacity: busy ? 0.5 : 1 }]}>
          <Text style={styles.buttonText}>{player.role === "admin" ? "Quitar admin" : "Dar admin"}</Text>
        </Pressable> : null}
      </View>) : null}
    </> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 58, paddingHorizontal: 20, paddingBottom: 120, gap: 12 },
  center: { flex: 1, justifyContent: "center", alignItems: "center", gap: 16, padding: 24 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 },
  headerIcon: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "900" },
  sections: { gap: 8, paddingVertical: 4 },
  section: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10 },
  heading: { fontSize: 21, fontWeight: "800", marginTop: 20 },
  stats: { flexDirection: "row", gap: 10, marginTop: 16 },
  card: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 5 },
  stat: { flex: 1 },
  number: { fontSize: 28, fontWeight: "900" },
  itemName: { fontSize: 15, fontWeight: "700" },
  playerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  matchListHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, marginTop: 18 },
  matchListTitle: { flexGrow: 1, marginTop: 0 },
  chosenButton: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: "auto", borderWidth: 1 },
  chosenMatch: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  removeMatch: { paddingHorizontal: 8, paddingVertical: 8 },
  input: { borderWidth: 1, borderRadius: 12, padding: 14 },
  button: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10 },
  buttonText: { color: "#FFFFFF", fontWeight: "800" },
});
