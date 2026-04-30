export interface ZeroDBConfig {
  url?: string;
  apiKey: string;
  projectId?: string;
}

export interface SupabaseCompatResponse<T> {
  data: T | null;
  error: SupabaseCompatError | null;
}

export interface SupabaseCompatError {
  message: string;
  code?: string;
  details?: string;
}

export interface MatchDocumentsParams {
  query_embedding: number[];
  match_threshold?: number;
  match_count?: number;
  filter?: Record<string, unknown>;
}

export interface MatchResult {
  id: string;
  content: string;
  metadata?: Record<string, unknown>;
  similarity: number;
  embedding?: number[];
}

export interface UpsertRow {
  id?: string;
  content: string;
  embedding?: number[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SelectOptions {
  head?: boolean;
  count?: 'exact' | 'planned' | 'estimated';
}

export interface FilterOptions {
  column: string;
  operator: string;
  value: unknown;
}

export type OrderDirection = 'asc' | 'desc';
