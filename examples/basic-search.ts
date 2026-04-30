/**
 * Basic semantic search example using zerodb-supabase-adapter
 *
 * This shows the drop-in replacement pattern:
 * swap createClient() for createZeroDBClient() and your existing
 * match_documents RPC calls work unchanged.
 */

import { createZeroDBClient } from '@ainative/zerodb-supabase-adapter';

// Initialize — same pattern as Supabase's createClient()
const supabase = createZeroDBClient({
  apiKey: process.env.ZERODB_API_KEY!,
});

async function searchDocuments(queryEmbedding: number[]) {
  // This is the EXACT same call you'd make with Supabase pgvector
  const { data, error } = await supabase.rpc('match_documents', {
    query_embedding: queryEmbedding,
    match_threshold: 0.7,
    match_count: 5,
  });

  if (error) {
    console.error('Search error:', error);
    return [];
  }

  return data ?? [];
}

async function indexDocument(id: string, content: string, embedding: number[]) {
  // Same as: supabase.from('documents').upsert({ id, content, embedding })
  const { error } = await supabase.from('documents').upsert({ id, content, embedding });
  if (error) throw new Error(error.message);
  console.log(`Indexed document ${id}`);
}

// Demo
async function main() {
  // Index a document
  const sampleEmbedding = Array.from({ length: 1536 }, () => Math.random() * 2 - 1);
  await indexDocument('doc-1', 'ZeroDB is a vector database for AI applications.', sampleEmbedding);

  // Search
  const queryEmbedding = Array.from({ length: 1536 }, () => Math.random() * 2 - 1);
  const results = await searchDocuments(queryEmbedding);
  console.log(`Found ${results.length} results`);
  results.forEach((r) => console.log(`  ${r.id} (score: ${r.similarity.toFixed(3)}): ${r.content}`));
}

main().catch(console.error);
