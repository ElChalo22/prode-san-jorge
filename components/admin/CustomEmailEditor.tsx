import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppAppearance } from "../../lib/appearance";
import { supabase } from "../../lib/supabase";
import { uploadImage } from "../../lib/userUploads";
import { darkColors, lightColors } from "../../theme/colors";

type Recipient = { id: string; username: string; email: string; total_count: number };
const message = (error: unknown, fallback: string) =>
  error && typeof error === "object" && "message" in error ? String(error.message) : fallback;

export default function CustomEmailEditor({ onQueued }: { onQueued: () => Promise<void> }) {
  const { isDark } = useAppAppearance();
  const colors = isDark ? darkColors : lightColors;
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [selected, setSelected] = useState<Record<string, Recipient>>({});
  const [allUsers, setAllUsers] = useState(false);
  const [total, setTotal] = useState(0);
  const [matches, setMatches] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState(randomUUID);
  const searchGeneration = useRef(0);
  const saving = useRef(false);

  const fetchRecipients = useCallback(async (searchText: string, offset: number) => {
    const { data, error } = await supabase.rpc("email_recipients_admin", { search_text: searchText, page_offset: offset });
    if (error) throw error;
    return (data ?? []) as Recipient[];
  }, []);

  useEffect(() => {
    const generation = ++searchGeneration.current;
    setLoading(true);
    setRecipients([]);
    setMatches(0);
    const timer = setTimeout(async () => {
      try {
        const rows = await fetchRecipients(search.trim(), 0);
        if (generation !== searchGeneration.current) return;
        setRecipients(rows);
        const count = Number(rows[0]?.total_count ?? 0);
        setMatches(count);
        if (!search.trim()) setTotal(count);
      } catch (error) {
        if (generation === searchGeneration.current) setError(message(error, "No se pudieron cargar los usuarios."));
      } finally {
        if (generation === searchGeneration.current) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); searchGeneration.current++; };
  }, [fetchRecipients, search]);

  const loadMore = async () => {
    const generation = searchGeneration.current;
    setLoading(true);
    try {
      const rows = await fetchRecipients(search.trim(), recipients.length);
      if (generation === searchGeneration.current) setRecipients((previous) => [...previous, ...rows]);
    } catch (error) {
      if (generation === searchGeneration.current) setError(message(error, "No se pudieron cargar los usuarios."));
    } finally {
      if (generation === searchGeneration.current) setLoading(false);
    }
  };

  const attachImage = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Iniciá sesión nuevamente.");
      const path = await uploadImage("email-images", user.id);
      if (path) setImagePath(path);
    } catch (error) {
      setError(message(error, "No se pudo subir la imagen."));
    } finally {
      setBusy(false);
    }
  };

  const count = allUsers ? total : Object.keys(selected).length;
  const valid = count > 0 && !!subject.trim() && !!body.trim();
  const queue = async () => {
    if (!preview || !valid || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { data, error } = await supabase.rpc("queue_custom_email", {
        campaign_id: campaignId, mail_subject: subject.trim(), mail_body: body.trim(), image_path: imagePath,
        recipient_ids: allUsers ? [] : Object.keys(selected), all_users: allUsers,
      });
      if (error) throw error;
      setNotice("Correo agregado a la cola para " + data + " usuarios.");
      setPreview(false);
      setSubject("");
      setBody("");
      setImagePath(null);
      setSelected({});
      setAllUsers(false);
      setCampaignId(randomUUID());
      await onQueued();
    } catch (error) {
      setError(message(error, "No pudimos confirmar el envío. Reintentá sin cambiar el mensaje."));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const text = { color: colors.text.primary };
  const muted = { color: colors.text.secondary };
  const input = [styles.input, { color: colors.text.primary, borderColor: colors.border }];
  const action = (label: string, run: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={run} style={styles.action}>
      <Text style={{ color: disabled ? colors.text.secondary : colors.primary, fontWeight: "800" }}>{label}</Text>
    </Pressable>
  );
  const imageUrl = imagePath ? supabase.storage.from("email-images").getPublicUrl(imagePath).data.publicUrl : null;

  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
    <Text style={[styles.title, text]}>Correo personalizado</Text>
    <Text style={muted}>Cada usuario con correo verificado recibe su propio mensaje.</Text>
    {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
    {notice && <Text style={{ color: colors.primary }}>{notice}</Text>}
    {preview ? <>
      <Text style={muted}>Para · {allUsers ? "Todos los usuarios (" + count + ")" : Object.values(selected).map((item) => "@" + item.username).join(", ")}</Text>
      <Text style={[styles.title, text]}>{subject}</Text>
      <Text style={text}>{body}</Text>
      {imageUrl && <Image source={{ uri: imageUrl }} style={styles.image} resizeMode="contain" />}
      {action(busy ? "Agregando a la cola…" : "Confirmar envío a " + count + " usuarios", () => void queue(), busy)}
      {action("Volver a editar", () => setPreview(false), busy)}
    </> : <>
      <TextInput accessibilityLabel="Asunto" placeholder="Asunto del correo" placeholderTextColor={colors.text.secondary}
        maxLength={160} value={subject} onChangeText={setSubject} style={input} editable={!busy} />
      <TextInput accessibilityLabel="Mensaje" placeholder="Escribí tu mensaje" placeholderTextColor={colors.text.secondary}
        multiline maxLength={20_000} value={body} onChangeText={setBody} style={[input, styles.body]} editable={!busy} />
      {action(imagePath ? "Cambiar imagen" : "Subir imagen", () => void attachImage(), busy)}
      {imagePath && action("Quitar imagen", () => setImagePath(null), busy)}
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: allUsers }} disabled={busy}
        onPress={() => setAllUsers(!allUsers)} style={styles.action}>
        <Text style={text}>{allUsers ? "☑" : "☐"} Todos los usuarios con correo verificado ({total})</Text>
      </Pressable>
      {!allUsers && <>
        <TextInput accessibilityLabel="Buscar destinatario" placeholder="Buscar por usuario o correo" placeholderTextColor={colors.text.secondary}
          value={search} onChangeText={setSearch} style={input} />
        {recipients.map((item) => <Pressable key={item.id} accessibilityRole="checkbox" accessibilityState={{ checked: !!selected[item.id] }}
          onPress={() => setSelected((previous) => {
            const next = { ...previous };
            if (next[item.id]) delete next[item.id];
            else next[item.id] = item;
            return next;
          })} style={styles.action}>
          <Text style={text}>{selected[item.id] ? "☑" : "☐"} @{item.username} · {item.email}</Text>
        </Pressable>)}
        {loading && <ActivityIndicator color={colors.primary} />}
        {!loading && recipients.length === 0 && <Text style={muted}>No se encontraron usuarios con correo verificado.</Text>}
        {recipients.length < matches && action("Cargar más usuarios", () => void loadMore(), loading)}
      </>}
      {action("Vista previa", () => setPreview(true), !valid || busy)}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 12 },
  title: { fontSize: 20, fontWeight: "800" },
  input: { borderWidth: 1, borderRadius: 12, padding: 12 },
  body: { minHeight: 130, textAlignVertical: "top" },
  action: { alignSelf: "flex-start", paddingVertical: 5 },
  image: { width: "100%", height: 180 },
});
