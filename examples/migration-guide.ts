/**
 * Migration Guide: Supabase pgvector → ZeroDB
 *
 * Step 1: Install the adapter
 *   npm install @ainative/zerodb-supabase-adapter
 *
 * Step 2: Replace your import and client initialization
 *
 * Step 3: That's it. Your existing pgvector queries work unchanged.
 */

// ─── BEFORE (Supabase) ───────────────────────────────────────────────────────
// import { createClient } from '@supabase/supabase-js'
//
// const supabase = createClient(
//   process.env.SUPABASE_URL!,
//   process.env.SUPABASE_ANON_KEY!
// )

// ─── AFTER (ZeroDB) ──────────────────────────────────────────────────────────
import { createZeroDBClient } from '@ainative/zerodb-supabase-adapter';

const supabase = createZeroDBClient({
  apiKey: process.env.ZERODB_API_KEY!,
  // Optional: custom URL if self-hosting
  // url: 'https://your-zerodb-instance.com/api/v1/public',
});

// ─── Your existing code stays the same ──────────────────────────────────────

// Semantic search (match_documents RPC)
async function findSimilarDocs(queryEmbedding: number[], userId: string) {
  const { data, error } = await supabase.rpc('match_documents', {
    query_embedding: queryEmbedding,
    match_threshold: 0.78,
    match_count: 10,
    filter: { user_id: userId },  // metadata filter
  });

  if (error) throw new Error(error.message);
  return data ?? [];
}

// Upsert documents
async function storeDocument(doc: {
  id: string;
  content: string;
  embedding: number[];
  userId: string;
}) {
  const { error } = await supabase.from('documents').upsert({
    id: doc.id,
    content: doc.content,
    embedding: doc.embedding,
    metadata: { user_id: doc.userId },
  });
  if (error) throw new Error(error.message);
}

// Fetch by filter
async function getUserDocs(userId: string) {
  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .eq('user_id', userId)
    .limit(20);

  if (error) throw new Error(error.message);
  return data ?? [];
}

// Delete a document
async function deleteDocument(id: string) {
  const { error } = await supabase.from('documents').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── What changes vs. Supabase ───────────────────────────────────────────────
//
// | Feature             | Supabase pgvector       | ZeroDB (this adapter)   |
// |---------------------|-------------------------|-------------------------|
// | Client init         | createClient(url, key)  | createZeroDBClient({apiKey}) |
// | match_documents RPC | ✅ Native               | ✅ Supported            |
// | .from().upsert()    | ✅ Native               | ✅ Supported            |
// | .from().select()    | ✅ Full PostgREST        | ✅ Basic filters        |
// | .from().delete()    | ✅ Native               | ✅ Supported            |
// | Complex SQL joins   | ✅ PostgREST             | ❌ Use ZeroDB API directly |
// | Row-level security  | ✅ Postgres RLS          | Via API key scoping     |
// | Realtime            | ✅ Native               | ❌ Not supported        |
// | Auth                | ✅ supabase.auth.*       | ❌ Use your own auth    |
//
// For full ZeroDB API capabilities beyond this compatibility layer,
// use the ZeroDB SDK directly: npm install @ainative/zerodb-sdk

export { findSimilarDocs, storeDocument, getUserDocs, deleteDocument };
