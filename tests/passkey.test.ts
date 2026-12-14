import { describe, expect, it } from "vitest";
import {
	base64UrlToBytes,
	bytesToBase64Url,
	derToP1363,
	generateChallenge,
	verifyPasskeyAssertion,
} from "../src/lib/passkey";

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

describe("passkey crypto utilities", () => {
	it("converts bytes to base64url and back symmetrically", () => {
		const original = new Uint8Array([0, 1, 2, 255, 128, 64, 32, 16]);
		const b64 = bytesToBase64Url(original);
		expect(b64).not.toContain("+");
		expect(b64).not.toContain("/");
		expect(b64).not.toContain("=");
		expect(Array.from(base64UrlToBytes(b64))).toEqual(Array.from(original));
	});

	it("generates a 32-byte random base64url challenge", () => {
		const c1 = generateChallenge();
		const c2 = generateChallenge();
		expect(c1).not.toBe(c2);
		expect(base64UrlToBytes(c1).length).toBe(32);
	});

	it("converts DER signature to 64-byte P1363", async () => {
		const keyPair = (await crypto.subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		)) as CryptoKeyPair;
		const data = new TextEncoder().encode("test payload");
		const p1363 = new Uint8Array(
			await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, data),
		);
		const converted = derToP1363(p1363ToDer(p1363));
		expect(Array.from(converted)).toEqual(Array.from(p1363));
	});

	it("verifies a full simulated ES256 passkey assertion", async () => {
		const keyPair = (await crypto.subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		)) as CryptoKeyPair;
		const spki = new Uint8Array(
			(await crypto.subtle.exportKey("spki", keyPair.publicKey)) as ArrayBuffer,
		);

		const challenge = generateChallenge();
		const origin = "https://garrul.raspy-salad-a4b7.workers.dev";
		const rpId = "garrul.raspy-salad-a4b7.workers.dev";

		const clientDataBytes = new TextEncoder().encode(
			JSON.stringify({ type: "webauthn.get", challenge, origin }),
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

		const result = await verifyPasskeyAssertion({
			publicKeySpkiBase64: bytesToBase64Url(spki),
			authenticatorDataBase64: bytesToBase64Url(authData),
			clientDataJsonBase64: bytesToBase64Url(clientDataBytes),
			signatureBase64: bytesToBase64Url(p1363ToDer(p1363Sig)),
			expectedChallenge: challenge,
			expectedOrigin: origin,
			expectedRpId: rpId,
		});

		expect(result.ok).toBe(true);
	});

	it("verifies an RS256 passkey assertion and rejects wrong challenge", async () => {
		const keyPair = (await crypto.subtle.generateKey(
			{
				name: "RSASSA-PKCS1-v1_5",
				modulusLength: 2048,
				publicExponent: new Uint8Array([1, 0, 1]),
				hash: "SHA-256",
			},
			true,
			["sign", "verify"],
		)) as CryptoKeyPair;
		const spki = new Uint8Array(
			(await crypto.subtle.exportKey("spki", keyPair.publicKey)) as ArrayBuffer,
		);

		const challenge = generateChallenge();
		const origin = "https://garrul.raspy-salad-a4b7.workers.dev";
		const rpId = "garrul.raspy-salad-a4b7.workers.dev";
		const clientDataBytes = new TextEncoder().encode(
			JSON.stringify({ type: "webauthn.get", challenge, origin }),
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

		const sig = new Uint8Array(
			await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keyPair.privateKey, signedData),
		);

		const ok = await verifyPasskeyAssertion({
			publicKeySpkiBase64: bytesToBase64Url(spki),
			authenticatorDataBase64: bytesToBase64Url(authData),
			clientDataJsonBase64: bytesToBase64Url(clientDataBytes),
			signatureBase64: bytesToBase64Url(sig),
			expectedChallenge: challenge,
			expectedOrigin: origin,
			expectedRpId: rpId,
		});
		expect(ok.ok).toBe(true);

		const bad = await verifyPasskeyAssertion({
			publicKeySpkiBase64: bytesToBase64Url(spki),
			authenticatorDataBase64: bytesToBase64Url(authData),
			clientDataJsonBase64: bytesToBase64Url(clientDataBytes),
			signatureBase64: bytesToBase64Url(sig),
			expectedChallenge: "wrong-challenge",
			expectedOrigin: origin,
			expectedRpId: rpId,
		});
		expect(bad.ok).toBe(false);
	});
});
