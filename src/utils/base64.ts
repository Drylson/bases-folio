const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
	BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i;
}
BASE64_LOOKUP["-".charCodeAt(0)] = 62;
BASE64_LOOKUP["_".charCodeAt(0)] = 63;

/**
 * Pure TypeScript RFC 4648 base64 encoder (zero `btoa` dependency).
 */
export function bytesToBase64(bytes: Uint8Array): string {
	let out = "";
	const len = bytes.length;
	for (let i = 0; i < len; i += 3) {
		const b0 = bytes[i] ?? 0;
		const b1 = i + 1 < len ? (bytes[i + 1] ?? 0) : 0;
		const b2 = i + 2 < len ? (bytes[i + 2] ?? 0) : 0;
		const triple = (b0 << 16) | (b1 << 8) | b2;
		out += BASE64_ALPHABET[(triple >>> 18) & 0x3f];
		out += BASE64_ALPHABET[(triple >>> 12) & 0x3f];
		out += i + 1 < len ? BASE64_ALPHABET[(triple >>> 6) & 0x3f] : "=";
		out += i + 2 < len ? BASE64_ALPHABET[triple & 0x3f] : "=";
	}
	return out;
}

/**
 * Pure TypeScript RFC 4648 base64url encoder (no padding, zero `btoa` dependency).
 */
export function bytesToBase64Url(bytes: Uint8Array): string {
	return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Pure TypeScript RFC 4648 base64 / base64url decoder (zero `atob` dependency).
 * Throws an Error when encountering invalid characters or malformed length.
 */
export function base64ToBytes(input: string): Uint8Array {
	const cleaned = input.replace(/\s+/g, "").replace(/=+$/g, "");
	if (cleaned.length === 0) {
		return new Uint8Array(0);
	}
	const remainder = cleaned.length % 4;
	if (remainder === 1) {
		throw new Error("Invalid base64 length");
	}
	const outLen = Math.floor((cleaned.length * 3) / 4);
	const out = new Uint8Array(outLen);
	let outIdx = 0;
	let buffer = 0;
	let bits = 0;

	for (let i = 0; i < cleaned.length; i += 1) {
		const code = cleaned.charCodeAt(i);
		const val = code < 128 ? (BASE64_LOOKUP[code] ?? -1) : -1;
		if (val < 0) {
			throw new Error("Invalid base64 character");
		}
		buffer = (buffer << 6) | val;
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			if (outIdx < outLen) {
				out[outIdx] = (buffer >>> bits) & 0xff;
				outIdx += 1;
			}
		}
	}
	return out;
}

/**
 * Alias for decoding base64url strings without padding (RFC 4648 §5).
 */
export function base64UrlToBytes(input: string): Uint8Array {
	return base64ToBytes(input);
}
