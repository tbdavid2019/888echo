import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { comments } from "../src/routes/api.comments";
import { installMockCaches, uninstallMockCaches } from "./helpers/mock-caches";
import type { Bindings } from "../src/index";

const MIGRATIONS_DIR = join(__dirname, "../src/db/migrations");

const makeD1 = (db: DatabaseSync): any => ({
	prepare(sql: string) {
		const stmt = db.prepare(sql);
		let bound: unknown[] = [];
		return {
			bind(...args: unknown[]) {
				bound = args;
				return this;
			},
			async run() {
				const r = stmt.run(...(bound as never[]));
				return { success: true, meta: { changes: r.changes } };
			},
			async first() {
				return stmt.get(...(bound as never[])) ?? null;
			},
			async all() {
				return { results: stmt.all(...(bound as never[])) };
			},
		};
	},
	async batch(stmts: Array<{ run(): Promise<unknown>; all(): Promise<unknown> }>) {
		const out = [];
		for (const s of stmts) out.push(await s.all());
		return out;
	},
});

const makeKv = () => {
	const store = new Map<string, string>();
	return {
		async get(key: string, type?: "json") {
			const raw = store.get(key);
			if (raw == null) return null;
			return type === "json" ? JSON.parse(raw) : raw;
		},
		async put(key: string, value: string) {
			store.set(key, value);
		},
		async delete(key: string) {
			store.delete(key);
		},
	};
};

const SLUG = "avatar-post";

let sqlite: DatabaseSync;
let env: Bindings;

beforeEach(() => {
	installMockCaches();
	sqlite = new DatabaseSync(":memory:");
	for (const file of readdirSync(MIGRATIONS_DIR)
		.filter((f) => f.endsWith(".sql"))
		.sort()) {
		sqlite.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
	}
	sqlite
		.prepare("INSERT INTO posts (slug, title, url, created_at) VALUES (?, ?, ?, ?)")
		.run(SLUG, "Avatar Test", null, 1_700_000_000_000);
	env = {
		DB: makeD1(sqlite),
		TREE_CACHE: makeKv(),
		SESSIONS: makeKv(),
		ANALYTICS: { writeDataPoint() {} },
		ENV: "dev",
		IP_HASH_SECRET: "test-secret",
		TURNSTILE_SECRET: "ts-test-secret",
	} as unknown as Bindings;
	vi.stubGlobal("fetch", async () => {
		return new Response(JSON.stringify({ success: true, hostname: "example.com" }), {
			status: 200,
			headers: { "content-type": "application/json" },
		});
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
	uninstallMockCaches();
});

const execCtx = {
	waitUntil() {},
	passThroughOnException() {},
} as unknown as ExecutionContext;

const app = () => new Hono<{ Bindings: Bindings }>().route("/", comments);

describe("Comment DiceBear avatar persistence & filtering", () => {
	it("persists valid DiceBear avatar_url for anonymous comments and falls back on invalid URLs", async () => {
		const avatarUrl = "https://api.dicebear.com/9.x/bottts/svg?seed=abc12345";
		const res = await app().request(
			"/",
			{
				method: "POST",
				headers: {
					"content-type": "application/json",
					"cf-connecting-ip": "203.0.113.10",
				},
				body: JSON.stringify({
					slug: SLUG,
					name: "AvatarGuest",
					avatar_url: avatarUrl,
					body: "Hello with custom avatar!",
					turnstile_token: "ok-token",
				}),
			},
			env as unknown as Record<string, unknown>,
			execCtx,
		);
		expect(res.status).toBe(201);
		const json = (await res.json()) as {
			comment: { author: { avatar_url: string | null; avatar_svg: string | null } };
		};
		expect(json.comment.author.avatar_url).toBe(avatarUrl);
		expect(json.comment.author.avatar_svg).toBeNull();

		const badRes = await app().request(
			"/",
			{
				method: "POST",
				headers: {
					"content-type": "application/json",
					"cf-connecting-ip": "203.0.113.11",
				},
				body: JSON.stringify({
					slug: SLUG,
					name: "UntrustedGuest",
					avatar_url: "https://evil.example/xss.svg",
					body: "Hello with untrusted avatar!",
					turnstile_token: "ok-token",
				}),
			},
			env as unknown as Record<string, unknown>,
			execCtx,
		);
		expect(badRes.status).toBe(201);
		const badJson = (await badRes.json()) as {
			comment: { author: { avatar_url: string | null; avatar_svg: string | null } };
		};
		expect(badJson.comment.author.avatar_url).toMatch(
			/^https:\/\/api\.dicebear\.com\/9\.x\/[a-z]+\/svg\?seed=/,
		);
		expect(badJson.comment.author.avatar_svg).toContain("<svg");
	});
});
