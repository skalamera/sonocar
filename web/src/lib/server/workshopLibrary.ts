import {
  resolveBuiltInCharmUrl,
  searchCharmManual,
  type WorkshopSnippet,
} from "@/lib/server/charmManual";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com";
const EMBED_DIM = 768;

export type { WorkshopSnippet };

function getSupabaseConfig(): { url: string; serviceKey: string } | null {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!url || !serviceKey) return null;
  return { url, serviceKey };
}

export function isWorkshopConfigured(): boolean {
  return true;
}

export async function listWorkshopLibraryKeys(): Promise<{
  configured: boolean;
  keys: string[];
  error?: string;
}> {
  const keys = new Set<string>(["2003 Mercedes-Benz CL 600"]);
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return { configured: true, keys: Array.from(keys) };
  }

  try {
    const res = await fetch(`${cfg.url}/rest/v1/rpc/list_car_library_keys`, {
      method: "POST",
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(4500),
    });

    if (res.ok) {
      const rows = (await res.json()) as { library_key?: string }[];
      for (const row of rows) {
        const key = (row.library_key ?? "").trim();
        if (key) keys.add(key);
      }
    }
    return { configured: true, keys: Array.from(keys) };
  } catch {
    return {
      configured: true,
      keys: Array.from(keys),
    };
  }
}

async function embedQueryText(query: string): Promise<number[] | null> {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    ""
  ).trim();
  if (!apiKey) return null;

  try {
    const res = await fetch(
      `${GEMINI_BASE_URL}/v1beta/models/gemini-embedding-001:embedContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "models/gemini-embedding-001",
          content: {
            parts: [{ text: query.trim().slice(0, 4000) }],
          },
          outputDimensionality: EMBED_DIM,
        }),
        signal: AbortSignal.timeout(5000),
      }
    );

    if (!res.ok) return null;
    const json = (await res.json()) as {
      embedding?: { values?: number[] };
    };
    const values = json.embedding?.values;
    if (!Array.isArray(values) || values.length !== EMBED_DIM) {
      return null;
    }
    return values;
  } catch {
    return null;
  }
}

export async function searchWorkshopLibraryChunks(
  libraryKey: string,
  query: string,
  matchCount = 8
): Promise<{
  configured: boolean;
  source?: "charm" | "supabase";
  snippets: WorkshopSnippet[];
  error?: string;
}> {
  const trimmedKey = libraryKey.trim();
  const trimmedQuery = query.trim();
  if (!trimmedKey || !trimmedQuery) {
    return { configured: true, snippets: [] };
  }

  const charmUrl = resolveBuiltInCharmUrl(trimmedKey);
  if (charmUrl) {
    try {
      const snippets = await searchCharmManual(
        charmUrl,
        trimmedQuery,
        Math.min(Math.max(matchCount, 1), 10)
      );
      return {
        configured: true,
        source: "charm",
        snippets,
      };
    } catch (err) {
      return {
        configured: true,
        source: "charm",
        snippets: [],
        error:
          err instanceof Error ? err.message : "Operation CHARM lookup failed",
      };
    }
  }

  const cfg = getSupabaseConfig();
  if (!cfg) {
    return { configured: false, snippets: [] };
  }

  try {
    const embedding = await embedQueryText(trimmedQuery);
    if (!embedding) {
      return {
        configured: true,
        snippets: [],
        error: "Could not compute embedding vector for workshop search.",
      };
    }

    const res = await fetch(`${cfg.url}/rest/v1/rpc/match_car_library_chunks`, {
      method: "POST",
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query_embedding: `[${embedding.join(",")}]`,
        match_library_key: trimmedKey,
        match_count: Math.min(Math.max(matchCount, 1), 16),
      }),
      signal: AbortSignal.timeout(5500),
    });

    if (!res.ok) {
      const msg = await res.text().catch(() => "");
      return {
        configured: true,
        snippets: [],
        error: `Supabase RPC failed (HTTP ${res.status}): ${msg.slice(0, 120)}`,
      };
    }

    const rows = (await res.json()) as WorkshopSnippet[];
    return {
      configured: true,
      snippets: Array.isArray(rows) ? rows : [],
    };
  } catch (err) {
    return {
      configured: true,
      snippets: [],
      error: err instanceof Error ? err.message : "Workshop search failed",
    };
  }
}
