# @ainative/zerodb-supabase-adapter

> Drop-in replacement for Supabase pgvector operations using ZeroDB.

Migrate from Supabase to ZeroDB with **minimal code changes** — swap one import and keep your existing `match_documents`, `upsert`, `select`, and `delete` calls working.

## Install

```bash
npm install @ainative/zerodb-supabase-adapter
```

## Quick Migration

**Before** (Supabase):
```ts
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!)
```

**After** (ZeroDB):
```ts
import { createZeroDBClient } from '@ainative/zerodb-supabase-adapter'

const supabase = createZeroDBClient({ apiKey: process.env.ZERODB_API_KEY! })
```

That's it. Your existing pgvector queries work unchanged:

```ts
// Semantic search — same call as before
const { data, error } = await supabase.rpc('match_documents', {
  query_embedding: queryEmbedding,
  match_threshold: 0.7,
  match_count: 5,
})

// Upsert — same call as before
await supabase.from('documents').upsert({
  id: 'doc-1',
  content: 'hello world',
  embedding: [0.1, 0.2, ...],
})

// Select with filter — same call as before
const { data } = await supabase.from('documents').select('*').eq('user_id', 'u123').limit(10)

// Delete — same call as before
await supabase.from('documents').delete().eq('id', 'doc-1')
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `ZERODB_API_KEY` | Your ZeroDB API key (get one at [ainative.studio](https://ainative.studio)) |

## API Reference

### `createZeroDBClient(config)`

```ts
const supabase = createZeroDBClient({
  apiKey: 'zdb_...',              // required
  url: 'https://...',             // optional: custom ZeroDB base URL
  projectId: 'your-project-id',   // required for rpc('match_documents', ...)
})
```

### `supabase.rpc('match_documents', params)`

```ts
const { data, error } = await supabase.rpc('match_documents', {
  query_embedding: number[],      // required: your query vector
  match_threshold?: number,       // optional: minimum similarity score (0–1)
  match_count?: number,           // optional: max results (default: 10)
  filter?: Record<string, unknown>, // optional: metadata filters
})
```

Returns `{ data: MatchResult[], error: null }` on success.

```ts
interface MatchResult {
  id: string
  content: string
  similarity: number
  metadata?: Record<string, unknown>
}
```

### `supabase.from(table)`

Returns a `QueryBuilder` with the following methods:

| Method | Description |
|--------|-------------|
| `.select(columns?)` | Fetch documents |
| `.upsert(data)` | Insert or update documents |
| `.delete()` | Delete documents |
| `.eq(column, value)` | Filter by equality |
| `.neq(column, value)` | Filter by inequality |
| `.limit(n)` | Limit results |
| `.order(column, opts?)` | Order results |

All terminal operations return `{ data, error }`.

## What This Adapter Covers

| Supabase Feature | Supported |
|-----------------|-----------|
| `rpc('match_documents', ...)` | ✅ Full support |
| `.from().upsert()` | ✅ Full support |
| `.from().select()` with basic filters | ✅ Supported |
| `.from().delete()` | ✅ Supported |
| Complex PostgREST queries | ❌ Use ZeroDB API directly |
| Supabase Auth (`supabase.auth.*`) | ❌ Not applicable |
| Realtime subscriptions | ❌ Not applicable |

For full ZeroDB capabilities (memory API, file storage, embeddings), see the [ZeroDB docs](https://ainative.studio/docs).

## Get a ZeroDB API Key

1. Sign up at [ainative.studio](https://ainative.studio)
2. Go to **Settings → API Keys**
3. Create a key with `vectors:read` and `vectors:write` scopes

## License

MIT — [AINative Studio](https://ainative.studio)
