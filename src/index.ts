/**
 * @ainative/zerodb-supabase-adapter
 *
 * Drop-in replacement for Supabase pgvector operations using ZeroDB.
 * Migrate from Supabase to ZeroDB with minimal code changes.
 *
 * Before (Supabase):
 *   const supabase = createClient(url, key)
 *   const { data } = await supabase.rpc('match_documents', { query_embedding, match_count: 5 })
 *
 * After (ZeroDB):
 *   const supabase = createZeroDBClient({ apiKey: 'zdb_...' })
 *   const { data } = await supabase.rpc('match_documents', { query_embedding, match_count: 5 })
 */

import {
  ZeroDBConfig,
  SupabaseCompatResponse,
  SupabaseCompatError,
  MatchDocumentsParams,
  MatchResult,
  UpsertRow,
  SelectOptions,
  FilterOptions,
  OrderDirection,
} from './types';

export * from './types';

const DEFAULT_BASE_URL = 'https://api.ainative.studio/api/v1/public';

function buildError(message: string, code?: string): SupabaseCompatError {
  return { message, code };
}

/**
 * QueryBuilder — mirrors Supabase's chainable query API for vector tables.
 * Supports .select(), .eq(), .order(), .limit(), .upsert(), .delete()
 */
class QueryBuilder<T = Record<string, unknown>> {
  private _table: string;
  private _baseUrl: string;
  private _apiKey: string;
  private _filters: FilterOptions[] = [];
  private _columns = '*';
  private _orderBy?: { column: string; direction: OrderDirection };
  private _limitCount?: number;
  private _upsertData?: UpsertRow[];
  private _deleteMode = false;
  private _method: 'select' | 'upsert' | 'delete' = 'select';

  constructor(table: string, baseUrl: string, apiKey: string) {
    this._table = table;
    this._baseUrl = baseUrl;
    this._apiKey = apiKey;
  }

  select(columns = '*', _opts?: SelectOptions): this {
    this._columns = columns;
    this._method = 'select';
    return this;
  }

  eq(column: string, value: unknown): this {
    this._filters.push({ column, operator: 'eq', value });
    return this;
  }

  neq(column: string, value: unknown): this {
    this._filters.push({ column, operator: 'neq', value });
    return this;
  }

  order(column: string, opts?: { ascending?: boolean }): this {
    this._orderBy = {
      column,
      direction: opts?.ascending === false ? 'desc' : 'asc',
    };
    return this;
  }

  limit(count: number): this {
    this._limitCount = count;
    return this;
  }

  async upsert(data: UpsertRow | UpsertRow[]): Promise<SupabaseCompatResponse<T[]>> {
    this._method = 'upsert';
    this._upsertData = Array.isArray(data) ? data : [data];
    return this._execute();
  }

  delete(): this {
    this._method = 'delete';
    this._deleteMode = true;
    return this;
  }

  /** Await the query directly (terminal operation for select/delete) */
  then<R>(
    onfulfilled: (value: SupabaseCompatResponse<T[]>) => R,
    onrejected?: (reason: unknown) => R
  ): Promise<R> {
    return this._execute().then(onfulfilled, onrejected);
  }

  private async _execute(): Promise<SupabaseCompatResponse<T[]>> {
    try {
      if (this._method === 'upsert' && this._upsertData) {
        return await this._upsertVectors(this._upsertData);
      }
      if (this._method === 'delete') {
        return await this._deleteVectors();
      }
      return await this._selectVectors();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { data: null, error: buildError(message) };
    }
  }

  private get _headers() {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this._apiKey}`,
    };
  }

  private async _selectVectors(): Promise<SupabaseCompatResponse<T[]>> {
    const params = new URLSearchParams();
    params.set('table', this._table);
    if (this._limitCount) params.set('limit', String(this._limitCount));
    for (const f of this._filters) {
      params.set(`filter[${f.column}]`, String(f.value));
    }

    const res = await fetch(`${this._baseUrl}/vectors?${params}`, {
      method: 'GET',
      headers: this._headers,
    });

    if (!res.ok) {
      const text = await res.text();
      return { data: null, error: buildError(text, String(res.status)) };
    }

    const json = (await res.json()) as Record<string, unknown>;
    const rawRows = (json.results ?? json.data ?? []) as Record<
      string,
      unknown
    >[];
    const rows: T[] = rawRows.map(
      (item: Record<string, unknown>) => this._normalizeRow(item) as T
    );
    return { data: rows, error: null };
  }

  private async _upsertVectors(rows: UpsertRow[]): Promise<SupabaseCompatResponse<T[]>> {
    const vectors = rows.map((row) => ({
      id: row.id,
      values: row.embedding ?? [],
      metadata: {
        content: row.content,
        table: this._table,
        ...row.metadata,
        ...Object.fromEntries(
          Object.entries(row).filter(
            ([k]) => !['id', 'embedding', 'content', 'metadata'].includes(k)
          )
        ),
      },
    }));

    const res = await fetch(`${this._baseUrl}/vectors/upsert`, {
      method: 'POST',
      headers: this._headers,
      body: JSON.stringify({ namespace: this._table, vectors }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { data: null, error: buildError(text, String(res.status)) };
    }

    return { data: rows as unknown as T[], error: null };
  }

  private async _deleteVectors(): Promise<SupabaseCompatResponse<T[]>> {
    const ids = this._filters.filter((f) => f.column === 'id').map((f) => f.value as string);

    const res = await fetch(`${this._baseUrl}/vectors/delete`, {
      method: 'DELETE',
      headers: this._headers,
      body: JSON.stringify({ namespace: this._table, ids }),
    });

    if (!res.ok) {
      const text = await res.text();
      return { data: null, error: buildError(text, String(res.status)) };
    }

    return { data: [], error: null };
  }

  private _normalizeRow(item: Record<string, unknown>): Record<string, unknown> {
    return {
      id: item.id,
      content: (item.metadata as Record<string, unknown>)?.content ?? '',
      embedding: item.values,
      similarity: item.score,
      metadata: item.metadata,
    };
  }
}

/**
 * ZeroDBSupabaseAdapter — Supabase-compatible client backed by ZeroDB.
 *
 * Implements:
 * - supabase.from(table)  → QueryBuilder (select, upsert, delete, eq, order, limit)
 * - supabase.rpc('match_documents', params) → semantic search via ZeroDB Memory API
 */
export class ZeroDBSupabaseAdapter {
  private _baseUrl: string;
  private _apiKey: string;
  private _projectId: string;

  constructor(config: ZeroDBConfig) {
    this._apiKey = config.apiKey;
    this._baseUrl = config.url ?? DEFAULT_BASE_URL;
    this._projectId = config.projectId ?? 'default';
  }

  /**
   * Returns a QueryBuilder for the given table (collection namespace in ZeroDB).
   *
   * @example
   * const { data, error } = await supabase.from('documents').select('*').eq('id', '123')
   */
  from<T = Record<string, unknown>>(table: string): QueryBuilder<T> {
    return new QueryBuilder<T>(table, this._baseUrl, this._apiKey);
  }

  /**
   * Supabase RPC compatibility layer.
   *
   * Supported functions:
   * - match_documents({ query_embedding, match_threshold?, match_count?, filter? })
   *   → Maps to ZeroDB semantic vector search
   *
   * @example
   * const { data, error } = await supabase.rpc('match_documents', {
   *   query_embedding: [0.1, 0.2, ...],
   *   match_threshold: 0.7,
   *   match_count: 5,
   * })
   */
  async rpc(
    fn: string,
    params?: Record<string, unknown>
  ): Promise<SupabaseCompatResponse<MatchResult[]>> {
    if (fn === 'match_documents') {
      return this._matchDocuments(params as unknown as MatchDocumentsParams);
    }
    // Passthrough for unknown RPC functions — return a clear error
    return {
      data: null,
      error: buildError(
        `RPC function "${fn}" is not supported by zerodb-supabase-adapter. ` +
          `Supported functions: match_documents`,
        'not_implemented'
      ),
    };
  }

  private async _matchDocuments(
    params: MatchDocumentsParams
  ): Promise<SupabaseCompatResponse<MatchResult[]>> {
    try {
      const body: Record<string, unknown> = {
        query_vector: params.query_embedding,
        top_k: params.match_count ?? 10,
      };
      if (params.match_threshold !== undefined) {
        body.min_score = params.match_threshold;
      }
      if (params.filter) {
        body.filter = params.filter;
      }

      const res = await fetch(
        `${this._baseUrl}/zerodb/${this._projectId}/database/vectors/search`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this._apiKey}`,
          },
          body: JSON.stringify(body),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return { data: null, error: buildError(text, String(res.status)) };
      }

      const json = (await res.json()) as Record<string, unknown>;
      // POST .../database/vectors/search returns the backend's
      // VectorSearchResult shape: { vectors: [...], total_count }.
      // `results` is kept only as a defensive fallback for older/alternate
      // deployments that may still echo the embeddings/search shape — the
      // real `vectors` key MUST be checked first (AINative-Studio/core#11348).
      const matches = (json.vectors ?? json.results ?? []) as Record<
        string,
        unknown
      >[];
      const results: MatchResult[] = matches.map(
        (item: Record<string, unknown>) => ({
          id: item.id as string,
          content:
            ((item.metadata as Record<string, unknown>)?.content as string) ?? '',
          metadata: item.metadata as Record<string, unknown>,
          similarity: item.score as number,
          embedding: item.values as number[] | undefined,
        })
      );

      return { data: results, error: null };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { data: null, error: buildError(message) };
    }
  }
}

/**
 * createZeroDBClient — factory matching Supabase's createClient() signature.
 *
 * @example
 * import { createZeroDBClient } from '@ainative/zerodb-supabase-adapter'
 *
 * const supabase = createZeroDBClient({
 *   apiKey: process.env.ZERODB_API_KEY!,
 * })
 */
export function createZeroDBClient(config: ZeroDBConfig): ZeroDBSupabaseAdapter {
  return new ZeroDBSupabaseAdapter(config);
}

export default createZeroDBClient;
