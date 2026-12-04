import { createZeroDBClient, ZeroDBSupabaseAdapter } from './index';

// Mock fetch globally
const mockFetch = jest.fn();
global.fetch = mockFetch;

function mockOk(body: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as Response);
}

function mockError(status: number, message: string) {
  return Promise.resolve({
    ok: false,
    status,
    json: () => Promise.resolve({ detail: message }),
    text: () => Promise.resolve(message),
  } as Response);
}

beforeEach(() => {
  mockFetch.mockReset();
});

describe('createZeroDBClient', () => {
  it('returns a ZeroDBSupabaseAdapter instance', () => {
    const client = createZeroDBClient({ apiKey: 'test-key' });
    expect(client).toBeInstanceOf(ZeroDBSupabaseAdapter);
  });
});

describe('rpc match_documents', () => {
  it('calls ZeroDB vector search endpoint', async () => {
    const results = [
      { id: 'doc-1', score: 0.92, metadata: { content: 'hello world' }, values: [] },
      { id: 'doc-2', score: 0.85, metadata: { content: 'foo bar' }, values: [] },
    ];
    mockFetch.mockReturnValueOnce(mockOk({ results }));

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    const { data, error } = await supabase.rpc('match_documents', {
      query_embedding: [0.1, 0.2, 0.3],
      match_count: 5,
      match_threshold: 0.7,
    });

    expect(error).toBeNull();
    expect(data).toHaveLength(2);
    expect(data![0].id).toBe('doc-1');
    expect(data![0].similarity).toBe(0.92);
    expect(data![0].content).toBe('hello world');

    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('/vectors/search');
    const body = JSON.parse(opts.body);
    expect(body.query_vector).toEqual([0.1, 0.2, 0.3]);
    expect(body.top_k).toBe(5);
    expect(body.min_score).toBe(0.7);
  });

  it('returns error on non-ok response', async () => {
    mockFetch.mockReturnValueOnce(mockError(401, 'Unauthorized'));

    const supabase = createZeroDBClient({ apiKey: 'bad-key' });
    const { data, error } = await supabase.rpc('match_documents', {
      query_embedding: [0.1, 0.2],
    });

    expect(data).toBeNull();
    expect(error).not.toBeNull();
    expect(error!.code).toBe('401');
  });

  it('returns not_implemented error for unknown rpc', async () => {
    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    const { data, error } = await supabase.rpc('some_other_function');

    expect(data).toBeNull();
    expect(error!.code).toBe('not_implemented');
    expect(error!.message).toContain('some_other_function');
  });

  it('defaults match_count to 10', async () => {
    mockFetch.mockReturnValueOnce(mockOk({ results: [] }));
    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    await supabase.rpc('match_documents', { query_embedding: [0.1] });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.top_k).toBe(10);
    expect(body.min_score).toBeUndefined();
  });

  // Regression test for AINative-Studio/core#11341.
  //
  // The real backend route POST /{project_id}/database/vectors/search
  // returns the Pydantic VectorSearchResult shape:
  //   { vectors: [...], total_count: number, search_time_ms: number }
  // NOT { results: [...] }. That `results` key belongs to the sibling
  // endpoint POST /{project_id}/embeddings/search (SemanticSearchResponse:
  // { results: [...], total_results: number }).
  //
  // Mocking the response as { results } (as the older tests above do)
  // hides the bug, because that happens to be the shape the buggy code
  // reads from -- it is not the shape the real endpoint returns.
  it('parses the real vectors/search response shape ({ vectors, total_count })', async () => {
    const vectors = [
      {
        id: 'doc-1',
        score: 0.92,
        metadata: { content: 'hello world' },
        values: [],
      },
      {
        id: 'doc-2',
        score: 0.85,
        metadata: { content: 'foo bar' },
        values: [],
      },
    ];
    mockFetch.mockReturnValueOnce(
      mockOk({ vectors, total_count: 2, search_time_ms: 4.2 })
    );

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    const { data, error } = await supabase.rpc('match_documents', {
      query_embedding: [0.1, 0.2, 0.3],
      match_count: 5,
    });

    expect(error).toBeNull();
    expect(data).not.toBeNull();
    expect(data).toHaveLength(2);
    expect(data![0].id).toBe('doc-1');
    expect(data![0].similarity).toBe(0.92);
    expect(data![0].content).toBe('hello world');
  });

  // Regression test for AINative-Studio/core#11341 (URL path).
  //
  // The real backend only serves this route under the /database/ segment:
  //   /api/v1/public/zerodb/{project_id}/database/vectors/search
  // A URL missing "/database/" or the project id 404s silently against
  // the real backend.
  it('posts to the {project_id}/database/vectors/search path', async () => {
    mockFetch.mockReturnValueOnce(mockOk({ vectors: [], total_count: 0, search_time_ms: 0.1 }));

    const supabase = createZeroDBClient({
      apiKey: 'zdb_test',
      projectId: 'proj-123',
    });
    await supabase.rpc('match_documents', { query_embedding: [0.1] });

    const [url] = mockFetch.mock.calls[0];
    expect(url).toContain('/proj-123/database/vectors/search');
  });
});

describe('from().upsert()', () => {
  it('upserts vectors to ZeroDB', async () => {
    mockFetch.mockReturnValueOnce(mockOk({ upserted: 1 }));

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    const { data, error } = await supabase.from('documents').upsert({
      id: 'doc-1',
      content: 'hello',
      embedding: [0.1, 0.2, 0.3],
    });

    expect(error).toBeNull();
    expect(data).toHaveLength(1);

    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('/vectors/upsert');
    const body = JSON.parse(opts.body);
    expect(body.namespace).toBe('documents');
    expect(body.vectors[0].id).toBe('doc-1');
    expect(body.vectors[0].values).toEqual([0.1, 0.2, 0.3]);
    expect(body.vectors[0].metadata.content).toBe('hello');
  });

  it('upserts an array of rows', async () => {
    mockFetch.mockReturnValueOnce(mockOk({ upserted: 2 }));

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    const { data, error } = await supabase.from('documents').upsert([
      { id: 'a', content: 'alpha', embedding: [0.1] },
      { id: 'b', content: 'beta', embedding: [0.2] },
    ]);

    expect(error).toBeNull();
    expect(data).toHaveLength(2);
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.vectors).toHaveLength(2);
  });
});

describe('from().select()', () => {
  it('fetches vectors from ZeroDB', async () => {
    mockFetch.mockReturnValueOnce(
      mockOk({
        results: [
          { id: 'x', score: 1.0, metadata: { content: 'test', table: 'docs' }, values: [0.5] },
        ],
      })
    );

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    const { data, error } = await supabase.from('docs').select('*');

    expect(error).toBeNull();
    expect(data![0].id).toBe('x');
    expect(data![0].content).toBe('test');
  });

  it('applies eq filter as query param', async () => {
    mockFetch.mockReturnValueOnce(mockOk({ results: [] }));

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    await supabase.from('docs').select('*').eq('user_id', 'u123');

    const [url] = mockFetch.mock.calls[0];
    expect(url).toContain('filter%5Buser_id%5D=u123');
  });

  it('applies limit as query param', async () => {
    mockFetch.mockReturnValueOnce(mockOk({ results: [] }));

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    await supabase.from('docs').select('*').limit(3);

    const [url] = mockFetch.mock.calls[0];
    expect(url).toContain('limit=3');
  });
});

describe('from().delete()', () => {
  it('sends delete request with ids from eq filter', async () => {
    mockFetch.mockReturnValueOnce(mockOk({}));

    const supabase = createZeroDBClient({ apiKey: 'zdb_test' });
    const { data, error } = await supabase.from('docs').delete().eq('id', 'doc-42');

    expect(error).toBeNull();
    expect(data).toEqual([]);

    const [url, opts] = mockFetch.mock.calls[0];
    expect(url).toContain('/vectors/delete');
    const body = JSON.parse(opts.body);
    expect(body.ids).toContain('doc-42');
  });
});

describe('authorization header', () => {
  it('sends Bearer token', async () => {
    mockFetch.mockReturnValueOnce(mockOk({ results: [] }));
    const supabase = createZeroDBClient({ apiKey: 'zdb_mykey' });
    await supabase.rpc('match_documents', { query_embedding: [0.1] });

    const opts = mockFetch.mock.calls[0][1];
    expect(opts.headers['Authorization']).toBe('Bearer zdb_mykey');
  });
});
