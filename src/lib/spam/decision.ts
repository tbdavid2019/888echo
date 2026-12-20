/**
 * Google Gemini Decisions API spam classifier (`gemini-decision-2`).
 *
 * Uses the dedicated non-generative Decisions endpoint:
 *   POST https://generativelanguage.googleapis.com/v1beta/decisions
 *
 * Note: `gemini-decision-*` models are incompatible with `:generateContent`.
 * Auth uses the `x-goog-api-key` header so the key never appears in URLs or logs.
 *
 * Privacy posture: comment author, page URL, first-comment flag, and body
 * (truncated to MAX_BODY_FOR_PROMPT) are sent to Google's Gemini API when
 * `SPAM_PROVIDER` is `"decision"` (or `"gemini"`) and `GEMINI_API_KEY` is set.
 * Failures and timeouts fail open as `null` ("no opinion") so a provider
 * outage never blocks legitimate comment posting.
 */

import { log } from "../log";
import type { SpamCheckInput, SpamVerdict } from "./index";

export const GEMINI_DECISIONS_URL =
	"https://generativelanguage.googleapis.com/v1beta/decisions";
export const DEFAULT_GEMINI_DECISION_MODEL = "gemini-decision-2";

const MAX_BODY_FOR_PROMPT = 2_000;
const TIMEOUT_MS = 5_000;

export type GeminiDecisionConfig = {
	apiKey: string;
	model?: string | undefined;
	/** Percent, 1–100: flag when P(spam) >= this / 100. */
	threshold: number;
};

const QUESTIONS = {
	spam: {
		type: "noul",
		instructions: "Is this blog comment spam?",
		criteria: {
			true: "SEO link farms, drug/casino/loan promos, paid backlink injections, gibberish or AI-generated promo, fake reviews with URLs.",
			false:
				"Genuine reactions, questions, disagreement or technical discussion, even if poorly written, short, off-topic or opinionated.",
		},
	},
};

const isProbability = (n: unknown): n is number =>
	typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;

const buildInputText = (input: SpamCheckInput): string => {
	const lines = [
		`Author: ${input.author_name}`,
		`First-time commenter: ${input.is_first_comment ? "yes" : "no"}`,
		input.post_url ? `Page: ${input.post_url}` : null,
		`Comment:\n${input.body_md.slice(0, MAX_BODY_FOR_PROMPT)}`,
	].filter((line): line is string => line !== null);
	return lines.join("\n");
};

export const checkGeminiDecision = async (
	cfg: GeminiDecisionConfig,
	input: SpamCheckInput,
): Promise<SpamVerdict | null> => {
	const apiKey = cfg.apiKey.trim();
	if (!apiKey) return null;
	const model = cfg.model?.trim() || DEFAULT_GEMINI_DECISION_MODEL;

	try {
		const res = await fetch(GEMINI_DECISIONS_URL, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"x-goog-api-key": apiKey,
			},
			body: JSON.stringify({
				model,
				input: buildInputText(input),
				questions: QUESTIONS,
			}),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});

		if (!res.ok) {
			log.warn("spam.adapter.error", {
				provider: "decision",
				backend: "gemini",
				status: res.status,
				model,
			});
			return null;
		}

		// biome-ignore lint/suspicious/noExplicitAny: external response is validated defensively below.
		const out: any = await res.json();
		const answer = out?.answers?.spam;
		const p = answer?.noul;
		if (!isProbability(p)) {
			log.warn("spam.adapter.error", {
				provider: "decision",
				backend: "gemini",
				error: "invalid_noul_probability",
				model,
			});
			return null;
		}

		const confidence = isProbability(answer?.confidence)
			? answer.confidence
			: null;
		// Divide threshold instead of multiplying p to avoid floating-point drift (0.57 * 100).
		const spam = p >= cfg.threshold / 100;
		const raw: Record<string, unknown> = {
			backend: "gemini",
			model,
			threshold: cfg.threshold,
			...(confidence !== null ? { confidence } : {}),
		};
		return spam
			? { spam, reason: "decision.spam", score: p, raw }
			: { spam, score: p, raw };
	} catch (err) {
		log.warn("spam.adapter.error", {
			provider: "decision",
			backend: "gemini",
			error: String(err),
			model,
		});
		return null;
	}
};
