import { afterEach, describe, expect, it, vi } from "vitest";
import { checkSpam, type SpamCheckInput } from "../src/lib/spam";
import {
	checkGeminiDecision,
	DEFAULT_GEMINI_DECISION_MODEL,
	GEMINI_DECISIONS_URL,
} from "../src/lib/spam/decision";

const input: SpamCheckInput = {
	body_md: "Check out cheap watches at https://spam.example",
	author_name: "Bob",
	author_email: null,
	user_agent: "test-ua",
	post_url: "https://blog.example/post",
	is_first_comment: true,
};

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("Gemini Decisions spam classifier", () => {
	it("calls /v1beta/decisions with x-goog-api-key header and returns spam verdict", async () => {
		const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
			return new Response(
				JSON.stringify({
					answers: {
						spam: { type: "noul", noul: 0.92, confidence: 0.97 },
					},
					usageMetadata: {
						promptTokenCount: 40,
						candidatesTokenCount: 0,
						totalTokenCount: 40,
					},
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		});
		vi.stubGlobal("fetch", fetchMock);

		const res = await checkGeminiDecision(
			{ apiKey: "test-key", threshold: 70 },
			input,
		);
		expect(res).toEqual({
			spam: true,
			reason: "decision.spam",
			score: 0.92,
			raw: {
				backend: "gemini",
				model: DEFAULT_GEMINI_DECISION_MODEL,
				threshold: 70,
				confidence: 0.97,
			},
		});

		const [url, init] = fetchMock.mock.calls[0]!;
		expect(url).toBe(GEMINI_DECISIONS_URL);
		const headers = init?.headers as Record<string, string>;
		expect(headers["x-goog-api-key"]).toBe("test-key");
		expect(init?.signal).toBeInstanceOf(AbortSignal);
		const payload = JSON.parse(String(init?.body));
		expect(payload.model).toBe(DEFAULT_GEMINI_DECISION_MODEL);
		expect(payload.questions.spam.type).toBe("noul");
		expect(payload.questions.spam.criteria).toBeUndefined();
	});

	it("returns ham when noul probability is below threshold / 100", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				new Response(
					JSON.stringify({
						answers: { spam: { type: "noul", noul: 0.12, confidence: 0.9 } },
					}),
					{ status: 200, headers: { "content-type": "application/json" } },
				),
			),
		);
		const res = await checkGeminiDecision(
			{ apiKey: "test-key", model: "gemini-decision-1", threshold: 70 },
			input,
		);
		expect(res).toMatchObject({
			spam: false,
			score: 0.12,
			raw: { backend: "gemini", model: "gemini-decision-1", threshold: 70 },
		});
	});

	it("avoids floating-point drift at exact threshold boundary (0.57 vs 57)", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				new Response(
					JSON.stringify({ answers: { spam: { type: "noul", noul: 0.57 } } }),
					{ status: 200, headers: { "content-type": "application/json" } },
				),
			),
		);
		const res = await checkGeminiDecision(
			{ apiKey: "test-key", threshold: 57 },
			input,
		);
		expect(res?.spam).toBe(true);
	});

	it("fails open as null when GEMINI_API_KEY is missing", async () => {
		expect(await checkSpam({ SPAM_PROVIDER: "decision" }, input)).toBeNull();
		expect(await checkSpam({ SPAM_PROVIDER: "gemini" }, input)).toBeNull();
	});

	it("fails open as null on non-2xx, invalid payload, or timeout", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("error", { status: 429 })),
		);
		expect(
			await checkGeminiDecision({ apiKey: "test-key", threshold: 70 }, input),
		).toBeNull();

		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				new Response(JSON.stringify({ answers: { spam: { noul: 1.5 } } }), {
					status: 200,
					headers: { "content-type": "application/json" },
				}),
			),
		);
		expect(
			await checkGeminiDecision({ apiKey: "test-key", threshold: 70 }, input),
		).toBeNull();

		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new DOMException("timed out", "TimeoutError");
			}),
		);
		expect(
			await checkGeminiDecision({ apiKey: "test-key", threshold: 70 }, input),
		).toBeNull();
	});

	it("dispatches both 'decision' and 'gemini' aliases via checkSpam", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				new Response(
					JSON.stringify({ answers: { spam: { type: "noul", noul: 0.85 } } }),
					{ status: 200, headers: { "content-type": "application/json" } },
				),
			),
		);
		for (const provider of ["decision", "gemini"]) {
			const res = await checkSpam(
				{
					SPAM_PROVIDER: provider,
					GEMINI_API_KEY: "test-key",
					GEMINI_DECISION_MODEL: "gemini-decision-2",
				},
				input,
				70,
			);
			expect(res?.spam).toBe(true);
		}
	});
});
