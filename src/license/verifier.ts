import { BASES_FOLIO_PUBLIC_KEY_JWK } from "./public-key";

export const LICENSE_PREFIX = "BF1";
export const LICENSE_PRODUCT_ID = "bases-folio";
export const LICENSE_TIER_PRO = "pro";
export const LICENSE_VERSION = 1;

export interface LicensePayload {
	v: number;
	p: string;
	t: string;
	i: string;
	s?: string;
	e?: string;
}

export type LicenseErrorCode =
	| "empty"
	| "invalid_format"
	| "invalid_payload"
	| "wrong_product"
	| "invalid_signature"
	| "crypto_unavailable";

export interface LicenseVerificationResult {
	valid: boolean;
	payload?: LicensePayload;
	errorCode?: LicenseErrorCode;
}

export interface ParsedLicenseParts {
	prefix: string;
	payloadBytes: Uint8Array;
	signatureBytes: Uint8Array;
	payload: LicensePayload;
}

function getSubtleCrypto(): SubtleCrypto | null {
	const cryptoObj = typeof window !== "undefined" ? window.crypto : typeof crypto !== "undefined" ? crypto : null;
	if (!cryptoObj || !cryptoObj.subtle) {
		return null;
	}
	return cryptoObj.subtle;
}

export function normalizeLicenseInput(raw: string): string {
	return raw.trim().replace(/\s+/g, "");
}

export function base64UrlToBytes(input: string): Uint8Array | null {
	if (!input || !/^[A-Za-z0-9\-_]+$/.test(input)) {
		return null;
	}
	const paddedLength = input.length + ((4 - (input.length % 4)) % 4);
	const base64 = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(paddedLength, "=");

	try {
		if (typeof atob === "function") {
			const binary = atob(base64);
			const bytes = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i += 1) {
				bytes[i] = binary.charCodeAt(i);
			}
			return bytes;
		}
		return null;
	} catch {
		return null;
	}
}

export function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i] ?? 0);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function isValidPayloadObject(value: unknown): value is LicensePayload {
	if (!value || typeof value !== "object") {
		return false;
	}
	const candidate = value as Record<string, unknown>;
	if (typeof candidate.v !== "number" || candidate.v !== LICENSE_VERSION) {
		return false;
	}
	if (typeof candidate.p !== "string" || typeof candidate.t !== "string") {
		return false;
	}
	if (typeof candidate.i !== "string" || candidate.i.trim().length === 0) {
		return false;
	}
	if (candidate.s !== undefined && typeof candidate.s !== "string") {
		return false;
	}
	if (candidate.e !== undefined && typeof candidate.e !== "string") {
		return false;
	}
	return true;
}

export function parseLicenseKey(
	raw: string,
): { ok: true; parts: ParsedLicenseParts } | { ok: false; errorCode: LicenseErrorCode } {
	const cleaned = normalizeLicenseInput(raw);
	if (!cleaned) {
		return { ok: false, errorCode: "empty" };
	}

	const segments = cleaned.split(".");
	if (segments.length !== 3 || segments[0] !== LICENSE_PREFIX) {
		return { ok: false, errorCode: "invalid_format" };
	}

	const payloadBytes = base64UrlToBytes(segments[1] ?? "");
	const signatureBytes = base64UrlToBytes(segments[2] ?? "");
	if (!payloadBytes || !signatureBytes || signatureBytes.length !== 64) {
		return { ok: false, errorCode: "invalid_format" };
	}

	let decoded: unknown;
	try {
		const text = new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes);
		decoded = JSON.parse(text);
	} catch {
		return { ok: false, errorCode: "invalid_payload" };
	}

	if (!isValidPayloadObject(decoded)) {
		return { ok: false, errorCode: "invalid_payload" };
	}

	if (decoded.p !== LICENSE_PRODUCT_ID || decoded.t !== LICENSE_TIER_PRO) {
		return { ok: false, errorCode: "wrong_product" };
	}

	return {
		ok: true,
		parts: {
			prefix: segments[0],
			payloadBytes,
			signatureBytes,
			payload: decoded,
		},
	};
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	return copy.buffer;
}

export async function verifyLicenseKey(
	raw: string,
	publicKeyJwk: JsonWebKey = BASES_FOLIO_PUBLIC_KEY_JWK,
): Promise<LicenseVerificationResult> {
	const parsed = parseLicenseKey(raw);
	if (!parsed.ok) {
		return { valid: false, errorCode: parsed.errorCode };
	}

	const subtle = getSubtleCrypto();
	if (!subtle) {
		return { valid: false, errorCode: "crypto_unavailable" };
	}

	try {
		const cryptoKey = await subtle.importKey(
			"jwk",
			publicKeyJwk,
			{ name: "ECDSA", namedCurve: "P-256" },
			false,
			["verify"],
		);
		const verified = await subtle.verify(
			{ name: "ECDSA", hash: { name: "SHA-256" } },
			cryptoKey,
			toArrayBuffer(parsed.parts.signatureBytes),
			toArrayBuffer(parsed.parts.payloadBytes),
		);
		if (!verified) {
			return { valid: false, errorCode: "invalid_signature" };
		}
		return { valid: true, payload: parsed.parts.payload };
	} catch {
		return { valid: false, errorCode: "invalid_signature" };
	}
}
