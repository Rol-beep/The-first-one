import "server-only";
import { embedMany } from "ai";
import { getEmbeddingModel, knowledgeEmbeddingDimensions } from "./model";
import { safeProfile, mergeHobbies, type ProfilePatch } from "./profile-policy";

import { getVerifiedUser } from "./auth";
import { createServerAuthClient } from "./auth/server";
import type { UIMessage } from "ai";
import { z } from "zod";
import { conversationText, storedMessageId } from "./conversation-text";
import { createClient } from "@supabase/supabase-js";

// Server-only service-role client: administrative maintenance and shared briefings only.
// Conversations, messages, profiles and per-user knowledge always use getUserSupabase().
export function getSupabase() {
  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new ConversationStorageError("Brak konfiguracji pamięci. Ustaw SUPABASE_URL i SUPABASE_SECRET_KEY na serwerze.");
  }

  return createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export class ConversationStorageError extends Error {
  constructor(message = "Nie udało się odczytać pamięci rozmów. Spróbuj ponownie.") {
    super(message);
    this.name = "ConversationStorageError";
  }
}

export class ConversationNotFoundError extends ConversationStorageError {
  constructor() { super("Nie znaleziono"); this.name = "ConversationNotFoundError"; }
}

function databaseError(error: { code?: string; message?: string }) {
  const code = error.code ?? "unknown";
  // Log only an error code, never SQL details, credentials, or message contents.
  console.error("[conversation-memory] database error", code);
  if (code === "22P02" || code === "42804") {
    return new ConversationStorageError("Niezgodny schemat bazy: identyfikatory rozmów i wiadomości muszą mieć typ UUID. Uruchom skrypt naprawczy SQL przyciskiem Run w Supabase.");
  }
  if (code === "42501") {
    return new ConversationStorageError("Brak uprawnień do zapisu rozmów. Sprawdź sesję zalogowanego użytkownika i polityki RLS.");
  }
  if (code === "23502") {
    const column = error.message?.match(/column "([a-z_]+)"/)?.[1];
    return new ConversationStorageError(`Baza wymaga dodatkowego pola${column ? ` „${column}”` : ""}. Schemat tabel nie odpowiada aplikacji.`);
  }
  return new ConversationStorageError(`Nie udało się odczytać lub zapisać rozmowy. Kod błędu bazy: ${/^[A-Z0-9]+$/.test(code) ? code : "nieznany"}.`);
}

// A publishable client carrying this request's verified user session. RLS is
// the ownership boundary; never fall back to the service-role client here.
async function getUserSupabase() {
  if (!await getVerifiedUser()) throw new ConversationStorageError("Zaloguj się ponownie.");
  return createServerAuthClient();
}

const rowSchema = z.object({
  id: z.uuid(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
});

export async function loadConversation(id: string): Promise<UIMessage[]> {
  const db = await getUserSupabase();
  const conversation = await db.from("conversations").select("id").eq("id", id).maybeSingle();
  if (conversation.error) throw databaseError(conversation.error);
  if (!conversation.data) throw new ConversationNotFoundError();
  const result = await db.from("messages").select("id, role, content").eq("conversation_id", id)
    .order("position", { ascending: true });
  if (result.error) throw databaseError(result.error);
  const rows = z.array(rowSchema).safeParse(result.data);
  if (!rows.success) throw new ConversationStorageError();
  return rows.data.map(row => ({ id: row.id, role: row.role, parts: [{ type: "text", text: row.content }] }));
}

export async function latestConversation(selectedId?: string) {
  if (selectedId) return { id: selectedId, messages: await loadConversation(selectedId) };
  const result = await (await getUserSupabase()).from("conversations").select("id")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (result.error) throw databaseError(result.error);
  if (!result.data) return null;
  const id = z.uuid().parse(result.data.id);
  return { id, messages: await loadConversation(id) };
}

export async function listConversations() {
  const result = await (await getUserSupabase()).from("conversations")
    .select("id, title, created_at, messages(count)").order("created_at", { ascending: false });
  if (result.error) throw databaseError(result.error);
  const rows = z.array(z.object({
    id: z.uuid(), title: z.string(), created_at: z.string(), messages: z.array(z.object({ count: z.number().int().nonnegative() })),
  })).safeParse(result.data);
  if (!rows.success) throw new ConversationStorageError();
  return rows.data.map(row => ({ id: row.id, title: row.title, createdAt: row.created_at, messageCount: row.messages[0]?.count ?? 0 }));
}

export async function prepareConversation(id: string, user: UIMessage) {
  const db = await getUserSupabase();
  const result = await db.from("conversations").upsert({
    id, title: conversationText(user).slice(0, 100) || "Nowa rozmowa",
  }, { onConflict: "id", ignoreDuplicates: true });
  if (result.error) {
    if (["23505", "42501"].includes(result.error.code)) throw new ConversationNotFoundError();
    throw databaseError(result.error);
  }
  return loadConversation(id);
}

export async function saveConversationTurn(id: string, user: UIMessage, assistant: UIMessage) {
  const db = await getUserSupabase();
  const access = await db.from("conversations").select("id").eq("id", id).maybeSingle();
  if (access.error) throw databaseError(access.error);
  if (!access.data) throw new ConversationNotFoundError();
  // One atomic pair; PostgreSQL sets user_id = auth.uid() for both rows.
  const { error } = await db.from("messages").upsert([
    { id: storedMessageId(id, "user", user.id), conversation_id: id, role: "user", content: conversationText(user) },
    { id: assistant.id, conversation_id: id, role: "assistant", content: conversationText(assistant) },
  ], { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new ConversationStorageError("Odpowiedź jest gotowa, ale nie udało się zapisać rozmowy. Zachowaj jej treść przed odświeżeniem.");
}

export async function setConversationTitle(id: string, title: string) {
  const { data, error } = await (await getUserSupabase()).from("conversations").update({ title }).eq("id", id).select("id");
  if (error) throw databaseError(error);
  if (!data?.length) throw new ConversationNotFoundError();
}
export async function deleteConversation(id: string) {
  const { data, error } = await (await getUserSupabase()).from("conversations").delete().eq("id", id).select("id");
  if (error) throw new ConversationStorageError("Nie udało się usunąć rozmowy. Spróbuj ponownie.");
  if (!data?.length) throw new ConversationNotFoundError();
}

// RLS + UNIQUE(user_id) selects at most one profile. No global singleton/RPC.
export async function getUserProfile() {
  const { data, error } = await (await getUserSupabase()).from("user_profiles").select("name, preferences").maybeSingle();
  if (error) throw new ConversationStorageError("Nie udało się wczytać profilu tego konta.");
  return safeProfile(data);
}

type StoredProfile = { name: string | null; preferences: Record<string, unknown> };
async function changeUserProfile(change: (current: StoredProfile) => StoredProfile, create = true) {
  const db = await getUserSupabase();
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await db.from("user_profiles").select("id, name, preferences").maybeSingle();
    if (current.error) throw new ConversationStorageError("Nie udało się wczytać profilu tego konta.");
    if (!current.data && !create) return;
    const previous: StoredProfile = current.data ? {
      name: current.data.name, preferences: z.record(z.string(), z.unknown()).parse(current.data.preferences),
    } : { name: null, preferences: {} };
    const next = change(previous);
    if (!current.data) {
      // user_id is deliberately absent: its database default is auth.uid().
      const inserted = await db.from("user_profiles").insert(next);
      if (inserted.error?.code === "23505") continue; // Another request created this user's profile.
      if (inserted.error) throw new ConversationStorageError("Nie udało się utworzyć profilu tego konta.");
      return;
    }
    let query = db.from("user_profiles").update(next).eq("id", current.data.id)
      .eq("preferences", JSON.stringify(previous.preferences));
    query = previous.name === null ? query.is("name", null) : query.eq("name", previous.name);
    const updated = await query.select("id");
    if (updated.error) throw new ConversationStorageError("Nie udało się zapisać profilu tego konta.");
    if (updated.data?.length) return;
  }
  throw new ConversationStorageError("Profil zmienił się w innym oknie. Spróbuj ponownie.");
}

// Used only with a name fetched from the verified Auth user on the server.
// The CAS retry also protects a name edited in another window during OAuth.
export async function fillMissingProfileName(name: string) {
  const safe = safeProfile({ name, preferences: {} });
  if (!safe.name) return;
  await changeUserProfile(previous => ({ ...previous, name: previous.name?.trim() ? previous.name : safe.name }));
}

export async function saveUserProfile(patch: ProfilePatch, appendHobbies = false) {
  const safe = safeProfile({ name: patch.name, preferences: patch.preferences });
  if (!safe.name && !Object.keys(safe.preferences).length) return;
  await changeUserProfile(previous => ({
    name: safe.name ?? previous.name,
    preferences: { ...previous.preferences, ...safe.preferences,
      ...(appendHobbies && safe.preferences.hobby ? { hobby: mergeHobbies(previous.preferences.hobby, safe.preferences.hobby) } : {}),
    },
  }));
}
export async function editUserProfile(field: string, value: string | null) {
  if (value !== null) {
    await saveUserProfile(field === "name" ? { name: value, preferences: {} } : { preferences: { [field]: value } });
    return;
  }
  await changeUserProfile(previous => {
    if (field === "name") return { ...previous, name: null };
    const preferences = { ...previous.preferences }; delete preferences[field];
    return { ...previous, preferences };
  }, false);
}
export async function clearUserProfile() {
  await changeUserProfile(() => ({ name: null, preferences: {} }), false);
}

export class KnowledgeSaveError extends Error {}
export class KnowledgeNotFoundError extends KnowledgeSaveError { constructor() { super("Nie znaleziono"); } }

export async function listKnowledgeDocuments() {
  const db = await getUserSupabase();
  const documents: import("./knowledge-import").KnowledgeDocument[] = [];
  for (let offset = 0; ; offset += 500) {
    const result = await db.from("documents").select("id,title,created_at,chunks(count)")
      .order("created_at", { ascending: false }).order("id").range(offset, offset + 499);
    if (result.error) throw new KnowledgeSaveError("Nie udało się wczytać dokumentów. Spróbuj odświeżyć listę.");
    for (const row of result.data ?? []) documents.push({
      id: String(row.id), title: row.title, createdAt: row.created_at, chunkCount: row.chunks?.[0]?.count ?? 0,
    });
    if (result.data.length < 500) return documents;
  }
}

export async function deleteKnowledgeDocument(id: string) {
  const result = await (await getUserSupabase()).rpc("delete_knowledge_document", { p_id: id });
  if (result.error?.code === "P0002") throw new KnowledgeNotFoundError();
  if (result.error) throw new KnowledgeSaveError("Nie udało się usunąć dokumentu. Odśwież listę i spróbuj ponownie. Sprawdź też, czy uruchomiono skrypt 20261124-knowledge-per-user.sql.");
}

export async function saveKnowledgeDocument(
  title: string, chunks: string[],
  expected: import("./knowledge-import").KnowledgeVersion[] = [],
  progress: (stage: import("./knowledge-import").KnowledgeStage) => void = () => {},
) {
  const db = await getUserSupabase();
  // Do not create a document until all embeddings are ready. The database RPC
  // commits the entire replacement/backfill or rolls back everything on error.
  const pendingSchema = z.object({
    document_id: z.union([z.uuid(), z.number().int().safe().nonnegative(), z.string().regex(/^\d+$/)]),
    chunk_index: z.number().int().nonnegative(), content: z.string().min(1),
  });
  const pending: z.infer<typeof pendingSchema>[] = [];
  progress("embedding");
  try {
    for (let offset = 0; ; offset += 500) {
      const page = await db.from("chunks").select("document_id,chunk_index,content")
        .is("embedding", null).order("document_id").order("chunk_index").range(offset, offset + 499);
      if (page.error) throw page.error;
      const rows = z.array(pendingSchema).parse(page.data);
      pending.push(...rows);
      if (rows.length < 500) break;
    }
  } catch {
    throw new KnowledgeSaveError("Nie udało się odczytać fragmentów do embeddingów. Sprawdź połączenie z Supabase i ponów import. Dotychczasowe dokumenty pozostały bez zmian.");
  }
  let vectors: number[][];
  try {
    const { embeddings } = await embedMany({
      model: getEmbeddingModel(), values: [...chunks, ...pending.map(row => row.content)],
      maxRetries: 0, abortSignal: AbortSignal.timeout(120_000),
    });
    vectors = z.array(z.array(z.number().finite()).length(knowledgeEmbeddingDimensions))
      .length(chunks.length + pending.length).parse(embeddings);
  } catch {
    throw new KnowledgeSaveError("Nie udało się utworzyć embeddingów. Sprawdź model i dostępne środki w OpenRouter, a potem ponów import. Nie zapisano niedokończonego dokumentu; stara wersja pozostała bez zmian.");
  }
  progress("save");
  const result = await db.rpc("commit_knowledge_import", {
    p_title: title,
    p_chunks: chunks.map((content, index) => ({ content, embedding: vectors[index] })),
    p_backfill: pending.map((row, index) => ({ documentId: String(row.document_id), chunkIndex: row.chunk_index,
      content: row.content, embedding: vectors[chunks.length + index] })),
    p_expected: expected,
  });
  if (result.error) {
    if (result.error.message?.includes("KNOWLEDGE_VERSION_CONFLICT")) {
      throw new KnowledgeSaveError("Wersja dokumentu zmieniła się w innym oknie. Odśwież listę i ponownie potwierdź zastąpienie.");
    }
    throw new KnowledgeSaveError("Nie udało się potwierdzić zapisu. Odśwież listę przed ponowieniem importu. Jeśli problem wraca, sprawdź połączenie z Supabase i wykonanie skryptu 20261124-knowledge-per-user.sql.");
  }
}

// Called exclusively by the authenticated agent endpoint's server-side tool.
export async function searchKnowledgeChunks(embedding: number[], signal: AbortSignal) {
  const vector = z.array(z.number().finite()).length(knowledgeEmbeddingDimensions).parse(embedding);
  const result = await (await getUserSupabase()).rpc("match_chunks", { query_embedding: vector, match_count: 3 }).abortSignal(signal);
  if (result.error) throw new KnowledgeSaveError("Nie udało się przeszukać bazy wiedzy.");
  return z.array(z.object({
    title: z.string().trim().min(1), content: z.string().min(1), similarity: z.number().finite(),
  })).parse(result.data).sort((a, b) => b.similarity - a.similarity).slice(0, 3);
}
