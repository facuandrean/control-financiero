import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as aiModule from "../dist/modules/whatsapp/whatsapp.ai.js";

type ContentItem = {
  role: "user" | "model";
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
};

const normalizeGeminiContents = (
  aiModule as unknown as {
    normalizeGeminiContents?: (
      history: Array<{ role: "user" | "assistant"; text: string }>,
      userParts: ContentItem["parts"]
    ) => ContentItem[];
  }
).normalizeGeminiContents;

const fetchGeminiWithRetry = (
  aiModule as unknown as {
    fetchGeminiWithRetry?: (
      endpoint: string,
      body: string,
      opts?: {
        fetchImpl?: typeof fetch;
        retryDelaysMs?: number[];
        timeoutMs?: number;
      }
    ) => Promise<Response>;
  }
).fetchGeminiWithRetry;

const fetchGeminiAcrossModels = (
  aiModule as unknown as {
    fetchGeminiAcrossModels?: (opts: {
      models: string[];
      apiKey: string;
      body: string;
      fetchImpl?: typeof fetch;
      primaryRetryDelaysMs?: number[];
      timeoutMs?: number;
    }) => Promise<{ response: Response; model: string }>;
  }
).fetchGeminiAcrossModels;

describe("whatsapp.ai resilience helpers", () => {
  it("normalizes Gemini contents by stripping empty/leading model turns and merging consecutive same-role turns", () => {
    assert.equal(typeof normalizeGeminiContents, "function");

    const normalized = normalizeGeminiContents!(
      [
        { role: "assistant", text: "Saludo inicial huérfano" },
        { role: "user", text: "   " },
        { role: "user", text: "Primer intento" },
        { role: "user", text: "Segundo intento consecutivo" },
        { role: "assistant", text: "Respuesta del bot" },
        { role: "user", text: "Mensaje fallido que quedó colgado" },
      ],
      [{ text: "Reintento actual" }]
    );

    // Must alternate strictly user -> model -> user
    assert.deepEqual(
      normalized.map((c) => c.role),
      ["user", "model", "user"]
    );
    assert.equal(normalized[0].parts.length, 2);
    assert.equal(normalized[2].parts.length, 2);
  });

  it("retries transient 503 responses and succeeds when a later attempt returns 200", async () => {
    assert.equal(typeof fetchGeminiWithRetry, "function");

    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      if (calls < 3) {
        return new Response("overloaded", { status: 503 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await fetchGeminiWithRetry!("https://example.test/gemini", "{}", {
      fetchImpl: mockFetch,
      retryDelaysMs: [1, 1],
    });

    assert.equal(res.status, 200);
    assert.equal(calls, 3);
  });

  it("does not retry non-retryable 400 or 429 responses", async () => {
    assert.equal(typeof fetchGeminiWithRetry, "function");

    let calls400 = 0;
    const mock400 = (async () => {
      calls400 += 1;
      return new Response("bad request", { status: 400 });
    }) as unknown as typeof fetch;

    const res400 = await fetchGeminiWithRetry!("https://example.test/gemini", "{}", {
      fetchImpl: mock400,
      retryDelaysMs: [1, 1],
    });
    assert.equal(res400.status, 400);
    assert.equal(calls400, 1);

    let calls429 = 0;
    const mock429 = (async () => {
      calls429 += 1;
      return new Response("rate limited", { status: 429 });
    }) as unknown as typeof fetch;

    const res429 = await fetchGeminiWithRetry!("https://example.test/gemini", "{}", {
      fetchImpl: mock429,
      retryDelaysMs: [1, 1],
    });
    assert.equal(res429.status, 429);
    assert.equal(calls429, 1);
  });

  it("falls back to secondary model when primary model returns 503", async () => {
    assert.equal(typeof fetchGeminiAcrossModels, "function");

    const requestedUrls: string[] = [];
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("gemini-3.5-flash-lite")) {
        return new Response("overloaded", { status: 503 });
      }
      if (url.includes("gemini-3.1-flash-lite")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response("unexpected", { status: 500 });
    }) as unknown as typeof fetch;

    const result = await fetchGeminiAcrossModels!({
      models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
      apiKey: "test-key",
      body: "{}",
      fetchImpl: mockFetch,
      primaryRetryDelaysMs: [1],
      timeoutMs: 1000,
    });

    assert.equal(result.response.status, 200);
    assert.equal(result.model, "gemini-3.1-flash-lite");
    // 2 attempts on primary (initial + 1 retry) + 1 attempt on fallback
    assert.equal(requestedUrls.length, 3);
  });

  it("does not fall back to secondary models on 400 or 401 client/auth errors", async () => {
    assert.equal(typeof fetchGeminiAcrossModels, "function");

    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response("invalid key", { status: 401 });
    }) as unknown as typeof fetch;

    const result = await fetchGeminiAcrossModels!({
      models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
      apiKey: "bad-key",
      body: "{}",
      fetchImpl: mockFetch,
      primaryRetryDelaysMs: [1],
      timeoutMs: 1000,
    });

    assert.equal(result.response.status, 401);
    assert.equal(result.model, "gemini-3.5-flash-lite");
    assert.equal(calls, 1);
  });
});
