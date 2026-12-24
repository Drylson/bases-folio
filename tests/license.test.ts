import { execFileSync } from "node:child_process";
import { webcrypto } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	bytesToBase64Url,
	normalizeLicenseInput,
	parseLicenseKey,
	verifyLicenseKey,
} from "../src/license/verifier";
import { BASES_FOLIO_PUBLIC_KEY_JWK } from "../src/license/public-key";

const { subtle } = webcrypto;
const encoder = new TextEncoder();

async function signWithKeyPair(
	privateKey: CryptoKey,
	payload: Record<string, unknown>,
	prefix = "BF1",
): Promise<string> {
	const payloadBytes = encoder.encode(JSON.stringify(payload));
	const sig = await subtle.sign(
		{ name: "ECDSA", hash: { name: "SHA-256" } },
		privateKey,
		payloadBytes,
	);
	return `${prefix}.${bytesToBase64Url(payloadBytes)}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

describe("offline ECDSA P-256 license verifier", () => {
	it("verifies a valid signed Pro key across patreon, lemonsqueezy, and polar sources", async () => {
		const pair = await subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const pubJwk = (await subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;

		for (const source of ["patreon", "lemonsqueezy", "polar"]) {
			const key = await signWithKeyPair(pair.privateKey, {
				e: "buyer@example.com",
				i: `BF-2026-${source}`,
				p: "bases-folio",
				s: source,
				t: "pro",
				v: 1,
			});
			const result = await verifyLicenseKey(`  ${key.slice(0, 20)}\n${key.slice(20)}  `, pubJwk);
			expect(result.valid).toBe(true);
			expect(result.payload?.i).toBe(`BF-2026-${source}`);
			expect(result.payload?.s).toBe(source);
		}
	});

	it("rejects empty, malformed, wrong-prefix, and wrong-product keys", async () => {
		const pair = await subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const pubJwk = (await subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;

		expect((await verifyLicenseKey("   ", pubJwk)).errorCode).toBe("empty");
		expect((await verifyLicenseKey("not-a-key", pubJwk)).errorCode).toBe("invalid_format");
		expect((await verifyLicenseKey("BF1.abc.def", pubJwk)).errorCode).toBe("invalid_format");

		const wrongPrefix = await signWithKeyPair(
			pair.privateKey,
			{ i: "BF-1", p: "bases-folio", t: "pro", v: 1 },
			"BF2",
		);
		expect((await verifyLicenseKey(wrongPrefix, pubJwk)).errorCode).toBe("invalid_format");

		const wrongProduct = await signWithKeyPair(pair.privateKey, {
			i: "BF-1",
			p: "other-plugin",
			t: "pro",
			v: 1,
		});
		expect((await verifyLicenseKey(wrongProduct, pubJwk)).errorCode).toBe("wrong_product");

		const missingId = await signWithKeyPair(pair.privateKey, {
			i: "",
			p: "bases-folio",
			t: "pro",
			v: 1,
		});
		expect((await verifyLicenseKey(missingId, pubJwk)).errorCode).toBe("invalid_payload");
	});

	it("rejects tampered payloads and signatures signed by a different key", async () => {
		const pairA = await subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const pairB = await subtle.generateKey(
			{ name: "ECDSA", namedCurve: "P-256" },
			true,
			["sign", "verify"],
		);
		const pubA = (await subtle.exportKey("jwk", pairA.publicKey)) as JsonWebKey;

		const validKey = await signWithKeyPair(pairA.privateKey, {
			i: "BF-2026-0042",
			p: "bases-folio",
			s: "patreon",
			t: "pro",
			v: 1,
		});

		const segments = validKey.split(".");
		const tamperedPayload = bytesToBase64Url(
			encoder.encode(
				JSON.stringify({
					i: "BF-2026-9999",
					p: "bases-folio",
					s: "patreon",
					t: "pro",
					v: 1,
				}),
			),
		);
		const tamperedKey = `${segments[0]}.${tamperedPayload}.${segments[2]}`;
		expect((await verifyLicenseKey(tamperedKey, pubA)).errorCode).toBe("invalid_signature");

		const foreignKey = await signWithKeyPair(pairB.privateKey, {
			i: "BF-2026-0042",
			p: "bases-folio",
			s: "patreon",
			t: "pro",
			v: 1,
		});
		expect((await verifyLicenseKey(foreignKey, pubA)).errorCode).toBe("invalid_signature");
	});

	it("normalizes whitespace and verifies a key issued by tools/license-cli.mjs", async () => {
		const cliPath = path.resolve(process.cwd(), "tools/license-cli.mjs");
		const tmpDir = mkdtempSync(path.join(os.tmpdir(), "bases-folio-test-"));
		const tmpPriv = path.join(tmpDir, "private-key.jwk.json");
		const tmpPub = path.join(tmpDir, "public-key.ts");

		try {
			execFileSync(
				process.execPath,
				[cliPath, "keygen", "--out", tmpPriv, "--pub-out", tmpPub],
				{ encoding: "utf8" },
			);
			const issued = execFileSync(
				process.execPath,
				[cliPath, "sign", "--id", "BF-TEST-0001", "--source", "patreon", "--key", tmpPriv],
				{ encoding: "utf8" },
			).trim();

			expect(normalizeLicenseInput(` ${issued}\n`)).toBe(issued);
			const parsed = parseLicenseKey(issued);
			expect(parsed.ok).toBe(true);

			const privJwk = JSON.parse(readFileSync(tmpPriv, "utf8")) as JsonWebKey;
			const pubJwk: JsonWebKey = {
				kty: privJwk.kty,
				crv: privJwk.crv,
				x: privJwk.x,
				y: privJwk.y,
				ext: true,
				key_ops: ["verify"],
			};
			const res = await verifyLicenseKey(issued, pubJwk);
			expect(res.valid).toBe(true);
			expect(res.payload?.i).toBe("BF-TEST-0001");
			expect(res.payload?.p).toBe("bases-folio");

			const verifyOut = execFileSync(
				process.execPath,
				[cliPath, "verify", issued, "--pub", tmpPub],
				{ encoding: "utf8" },
			);
			expect(verifyOut).toContain("VALID");
		} finally {
			rmSync(tmpDir, { recursive: true, force: true });
		}

		const realPrivPath = path.resolve(process.cwd(), "tools/.secrets/private-key.jwk.json");
		if (existsSync(realPrivPath)) {
			const realIssued = execFileSync(
				process.execPath,
				[cliPath, "sign", "--id", "BF-TEST-REAL", "--source", "patreon"],
				{ encoding: "utf8" },
			).trim();
			const realRes = await verifyLicenseKey(realIssued, BASES_FOLIO_PUBLIC_KEY_JWK);
			expect(realRes.valid).toBe(true);
		}
	});
});
