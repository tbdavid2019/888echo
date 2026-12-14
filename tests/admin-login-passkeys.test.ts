import { afterEach, describe, expect, it, vi } from "vitest";
import { bytesToBase64Url } from "../src/lib/passkey";
import { ADMIN_SID, MOD_SID, adminHarness, makeKv } from "./helpers/admin-sqlite";

const p1363ToDer = (p1363Sig: Uint8Array): Uint8Array => {
	const r = p1363Sig.slice(0, 32);
	const s = p1363Sig.slice(32, 64);
	const rEncoded = (r[0] as number) & 0x80 ? new Uint8Array([0x00, ...r]) : r;
	const sEncoded = (s[0] as number) & 0x80 ? new Uint8Array([0x00, ...s]) : s;
	return new Uint8Array([
		0x30,
		2 + rEncoded.length + 2 + sEncoded.length,
		0x02,
		rEncoded.length,
		...rEncoded,
		0x02,
		sEncoded.length,
		...sEncoded,
	]);
};

describe("Admin Login & Passkeys Routes", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const setup = (extra: Record<string, unknown> = {}) => {
		const oauthState = makeKv();
		const h = adminHarness({
			ENV: "production",
			ADMIN_EMAILS: "admin@example.com",
			OAUTH_STATE: oauthState,
			EMAIL_PROVIDER: "resend",
			EMAIL_FROM: "Garrul <noreply@example.com>",
			RESEND_API_KEY: "re_test_key",
			...extra,
		});
		return { ...h, oauthState };
	};

	it("serves /admin/login page and client script without authentication", async () => {
		const { request } = setup();

		const pageRes = await request("/admin/login", { headers: { cookie: "" } });
		expect(pageRes.status).toBe(200);
		const html = await pageRes.text();
		expect(html).toContain("Garrul 管理員登入");
		expect(html).toContain("btn-passkey");
		expect(html).toContain("email-input");

		const jsRes = await request("/admin/login/app.js", { headers: { cookie: "" } });
		expect(jsRes.status).toBe(200);
		expect(jsRes.headers.get("content-type")).toContain("text/javascript");
	});

	it("redirects to /admin if already logged in as admin", async () => {
		const { request } = setup();
		const res = await request("/admin/login", { sid: ADMIN_SID });
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/admin");
	});

	it("returns 503 when sending email OTP without configured mail credentials", async () => {
		const { request } = setup({ RESEND_API_KEY: "" });
		const res = await request("/admin/api/login/email-code/send", {
			method: "POST",
			headers: { cookie: "" },
			body: { email: "admin@example.com" },
		});
		expect(res.status).toBe(503);
	});

	it("handles email OTP code sending, wrong attempts, and successful sign-in", async () => {
		const { request, sqlite } = setup();

		let capturedHtml = "";
		vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
			if (typeof init?.body === "string") {
				capturedHtml = (JSON.parse(init.body) as { html?: string }).html ?? "";
			}
			return new Response(JSON.stringify({ id: "email_123" }), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		});

		const nonAdminRes = await request("/admin/api/login/email-code/send", {
			method: "POST",
			headers: { cookie: "" },
			body: { email: "stranger@example.com" },
		});
		expect(nonAdminRes.status).toBe(403);

		const sendRes = await request("/admin/api/login/email-code/send", {
			method: "POST",
			headers: { cookie: "" },
			body: { email: "admin@example.com" },
		});
		expect(sendRes.status).toBe(200);

		const otpMatch = capturedHtml.match(/>(\d{6})</);
		expect(otpMatch?.[1]).toBeDefined();
		const otpCode = otpMatch?.[1] as string;

		const wrongRes = await request("/admin/api/login/email-code/verify", {
			method: "POST",
			headers: { cookie: "" },
			body: { email: "admin@example.com", code: "000000" },
		});
		expect(wrongRes.status).toBe(400);

		const afterWrong = sqlite
			.prepare("SELECT attempts FROM admin_login_codes WHERE email = ?")
			.get("admin@example.com") as { attempts: number };
		expect(afterWrong.attempts).toBe(1);

		const okRes = await request("/admin/api/login/email-code/verify", {
			method: "POST",
			headers: { cookie: "" },
			body: { email: "admin@example.com", code: otpCode },
		});
		expect(okRes.status).toBe(200);
		expect(okRes.headers.get("set-cookie")).toContain("__Host-garrul_sess=");
	});

	it("registers a Passkey, signs in with a verified assertion, and deletes it", async () => {
		const { request, sqlite } = setup();

		const keyPair = (await crypto.subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		)) as CryptoKeyPair;
		const spki = new Uint8Array(
			(await crypto.subtle.exportKey("spki", keyPair.publicKey)) as ArrayBuffer,
		);
		const credentialId = "cred_test_123";

		const regChalRes = await request("/admin/api/passkeys/register-challenge", {
			method: "POST",
			sid: ADMIN_SID,
		});
		expect(regChalRes.status).toBe(200);
		const regChalData = (await regChalRes.json()) as { challenge: string; rpId: string };

		const regRes = await request("/admin/api/passkeys/register", {
			method: "POST",
			sid: ADMIN_SID,
			body: {
				name: "MacBook Touch ID",
				credentialId,
				publicKeySpki: bytesToBase64Url(spki),
				challenge: regChalData.challenge,
			},
		});
		expect(regRes.status).toBe(200);
		const regBody = (await regRes.json()) as { ok: boolean; id: string };
		expect(regBody.ok).toBe(true);

		const loginChalRes = await request("/admin/api/login/passkey/challenge", {
			method: "POST",
			headers: { cookie: "" },
		});
		expect(loginChalRes.status).toBe(200);
		const loginChal = (await loginChalRes.json()) as { challenge: string; rpId: string };

		const origin = "http://localhost";
		const rpId = "localhost";
		const clientDataBytes = new TextEncoder().encode(
			JSON.stringify({ type: "webauthn.get", challenge: loginChal.challenge, origin }),
		);
		const rpIdHash = new Uint8Array(
			await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId)),
		);
		const authData = new Uint8Array(37);
		authData.set(rpIdHash, 0);
		authData[32] = 0x01;
		const clientDataHash = await crypto.subtle.digest("SHA-256", clientDataBytes);
		const signedData = new Uint8Array(37 + 32);
		signedData.set(authData, 0);
		signedData.set(new Uint8Array(clientDataHash), 37);

		const p1363Sig = new Uint8Array(
			await crypto.subtle.sign(
				{ name: "ECDSA", hash: "SHA-256" },
				keyPair.privateKey,
				signedData,
			),
		);

		const verifyRes = await request("/admin/api/login/passkey/verify", {
			method: "POST",
			headers: { cookie: "" },
			body: {
				credentialId,
				authenticatorData: bytesToBase64Url(authData),
				clientDataJSON: bytesToBase64Url(clientDataBytes),
				signature: bytesToBase64Url(p1363ToDer(p1363Sig)),
				challenge: loginChal.challenge,
			},
		});
		expect(verifyRes.status).toBe(200);
		expect(verifyRes.headers.get("set-cookie")).toContain("__Host-garrul_sess=");

		const row = sqlite
			.prepare("SELECT counter, last_used_at FROM admin_passkeys WHERE id = ?")
			.get(regBody.id) as { counter: number; last_used_at: number | null };
		expect(row.counter).toBe(1);
		expect(row.last_used_at).not.toBeNull();

		const delRes = await request(`/admin/api/passkeys/${regBody.id}`, {
			method: "DELETE",
			sid: ADMIN_SID,
		});
		expect(delRes.status).toBe(200);
	});

	it("gates /admin/passkeys behind admin authentication", async () => {
		const { request } = setup();

		expect((await request("/admin/passkeys", { headers: { cookie: "" } })).status).toBe(401);
		expect((await request("/admin/passkeys", { sid: MOD_SID })).status).toBe(403);

		const authRes = await request("/admin/passkeys", { sid: ADMIN_SID });
		expect(authRes.status).toBe(200);
		const html = await authRes.text();
		expect(html).toContain("Passkey 生物辨識與安全金鑰管理");
		expect(html).toContain("btn-add-passkey");
	});

	it("serves /admin/passkeys/app.js client script", async () => {
		const { request } = setup();
		const res = await request("/admin/passkeys/app.js");
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/javascript");
	});

	it("signs out and redirects to /admin/login on /admin/logout", async () => {
		const { request } = setup();
		const res = await request("/admin/logout", { sid: ADMIN_SID });
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("/admin/login");
		const setCookie = res.headers.get("set-cookie") || "";
		expect(setCookie).toContain("Max-Age=0");
	});
});
