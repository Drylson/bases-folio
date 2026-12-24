#!/usr/bin/env node
/**
 * Private local CLI for managing Bases Folio offline ECDSA P-256 (ES256) license keys.
 * NEVER bundled into main.js and NEVER commit tools/.secrets/ to git.
 *
 * Commands:
 *   node tools/license-cli.mjs keygen [--out tools/.secrets/private-key.jwk.json] [--pub-out src/license/public-key.ts]
 *   node tools/license-cli.mjs sign --id BF-2026-0001 [--email buyer@example.com] [--source patreon] [--key tools/.secrets/private-key.jwk.json]
 *   node tools/license-cli.mjs batch --count 10 --prefix BF-2026 [--source patreon] [--key tools/.secrets/private-key.jwk.json] [--csv]
 *   node tools/license-cli.mjs verify <BF1.payload.sig> [--pub src/license/public-key.ts]
 */

import { webcrypto } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const { subtle } = webcrypto;
const DEFAULT_PRIVATE_PATH = "tools/.secrets/private-key.jwk.json";
const DEFAULT_PUBLIC_TS_PATH = "src/license/public-key.ts";
const LICENSE_PREFIX = "BF1";
const PRODUCT_ID = "bases-folio";

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(input) {
  const normalized = input.replaceAll("-", "+").replaceAll("_", "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return new Uint8Array(Buffer.from(normalized + padding, "base64"));
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[key] = "true";
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function canonicalPayloadJson(payload) {
  const ordered = {
    ...(payload.e ? { e: String(payload.e).trim().toLowerCase() } : {}),
    i: String(payload.i).trim(),
    p: PRODUCT_ID,
    s: String(payload.s || "patreon").trim().toLowerCase(),
    t: "pro",
    v: 1,
  };
  const sortedKeys = Object.keys(ordered).sort();
  const canonical = {};
  for (const k of sortedKeys) {
    canonical[k] = ordered[k];
  }
  return JSON.stringify(canonical);
}

async function generateKeyPairFiles(privateOut, publicTsOut) {
  const pair = await subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const privateJwk = await subtle.exportKey("jwk", pair.privateKey);
  const publicJwk = await subtle.exportKey("jwk", pair.publicKey);

  mkdirSync(path.dirname(privateOut), { recursive: true });
  writeFileSync(privateOut, `${JSON.stringify(privateJwk, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  try {
    chmodSync(privateOut, 0o600);
  } catch {
    // Windows filesystems ignore POSIX chmod.
  }

  const publicTs = `/**
 * Public ECDSA P-256 (ES256) verification key for Bases Folio Pro licenses.
 * Safe to ship inside the open-source plugin.
 * Generated with: node tools/license-cli.mjs keygen
 * The matching private key lives ONLY in tools/.secrets/private-key.jwk.json (gitignored).
 */
export const BASES_FOLIO_PUBLIC_KEY_JWK: JsonWebKey = ${JSON.stringify(
    {
      kty: publicJwk.kty,
      crv: publicJwk.crv,
      x: publicJwk.x,
      y: publicJwk.y,
      ext: true,
      key_ops: ["verify"],
    },
    null,
    2,
  )};
`;
  mkdirSync(path.dirname(publicTsOut), { recursive: true });
  writeFileSync(publicTsOut, publicTs, "utf8");

  console.log(`Private key saved to: ${privateOut} (KEEP SECRET, NEVER COMMIT)`);
  console.log(`Public key written to: ${publicTsOut}`);
}

async function signPayload(privateKeyPath, payload) {
  const jwk = JSON.parse(readFileSync(privateKeyPath, "utf8"));
  const privateKey = await subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const json = canonicalPayloadJson(payload);
  const encoder = new TextEncoder();
  const messageBytes = encoder.encode(json);
  const signature = await subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    privateKey,
    messageBytes,
  );
  return `${LICENSE_PREFIX}.${toBase64Url(messageBytes)}.${toBase64Url(new Uint8Array(signature))}`;
}

function loadPublicJwkFromTs(publicTsPath) {
  const content = readFileSync(publicTsPath, "utf8");
  const match = content.match(/=\s*(\{[\s\S]*?\});/);
  if (!match) {
    throw new Error(`Could not parse public JWK from ${publicTsPath}`);
  }
  return JSON.parse(match[1]);
}

async function verifyLicense(licenseKey, publicTsPath) {
  const cleaned = String(licenseKey).trim().replace(/\s+/g, "");
  const parts = cleaned.split(".");
  if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX) {
    throw new Error("Invalid license key format.");
  }
  const payloadBytes = fromBase64Url(parts[1]);
  const sigBytes = fromBase64Url(parts[2]);
  const jwk = loadPublicJwkFromTs(publicTsPath);
  const publicKey = await subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const ok = await subtle.verify(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    publicKey,
    sigBytes,
    payloadBytes,
  );
  if (!ok) {
    throw new Error("Invalid cryptographic signature.");
  }
  const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  console.log("VALID", JSON.stringify(payload, null, 2));
}

function printUsage() {
  console.log(`Usage:
  node tools/license-cli.mjs keygen [--out ${DEFAULT_PRIVATE_PATH}] [--pub-out ${DEFAULT_PUBLIC_TS_PATH}]
  node tools/license-cli.mjs sign --id BF-2026-0001 [--email buyer@example.com] [--source patreon] [--key ${DEFAULT_PRIVATE_PATH}]
  node tools/license-cli.mjs batch --count 10 --prefix BF-2026 [--start 1] [--source patreon] [--key ${DEFAULT_PRIVATE_PATH}] [--csv]
  node tools/license-cli.mjs verify <LICENSE_KEY> [--pub ${DEFAULT_PUBLIC_TS_PATH}]`);
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const command = positional[0];

  if (!command || command === "help" || command === "--help") {
    printUsage();
    return;
  }

  if (command === "keygen") {
    await generateKeyPairFiles(
      flags.out || DEFAULT_PRIVATE_PATH,
      flags["pub-out"] || DEFAULT_PUBLIC_TS_PATH,
    );
    return;
  }

  if (command === "sign") {
    const id = flags.id;
    if (!id) {
      throw new Error("Missing required flag: --id <LICENSE_ID>");
    }
    const key = await signPayload(flags.key || DEFAULT_PRIVATE_PATH, {
      i: id,
      e: flags.email,
      s: flags.source || "patreon",
    });
    console.log(key);
    return;
  }

  if (command === "batch") {
    const count = Number.parseInt(flags.count || "10", 10);
    const start = Number.parseInt(flags.start || "1", 10);
    const prefix = flags.prefix || `BF-${new Date().getUTCFullYear()}`;
    const source = flags.source || "patreon";
    const keyPath = flags.key || DEFAULT_PRIVATE_PATH;
    const asCsv = flags.csv === "true";

    if (!Number.isInteger(count) || count < 1 || count > 1000) {
      throw new Error("--count must be an integer between 1 and 1000.");
    }
    if (asCsv) {
      console.log("license_id,source,license_key");
    }
    for (let i = 0; i < count; i += 1) {
      const seq = String(start + i).padStart(4, "0");
      const id = `${prefix}-${seq}`;
      const signed = await signPayload(keyPath, { i: id, s: source });
      console.log(asCsv ? `${id},${source},${signed}` : signed);
    }
    return;
  }

  if (command === "verify") {
    const candidate = positional[1];
    if (!candidate) {
      throw new Error("Missing license key argument.");
    }
    await verifyLicense(candidate, flags.pub || DEFAULT_PUBLIC_TS_PATH);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
