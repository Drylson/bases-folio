/**
 * Public ECDSA P-256 (ES256) verification key for Bases Folio Pro licenses.
 * Safe to ship inside the open-source plugin.
 * Generated with: node tools/license-cli.mjs keygen
 * The matching private key lives ONLY in tools/.secrets/private-key.jwk.json (gitignored).
 */
export const BASES_FOLIO_PUBLIC_KEY_JWK: JsonWebKey = {
  "kty": "EC",
  "crv": "P-256",
  "x": "-4_Zj67mA160qeNG29OxxVgaDhKEpqm3Mjqq3F1Sk5E",
  "y": "2RIUqwzd1BiksuK1L8B1s9zNlReccqcQ6Uvy4BZAhGQ",
  "ext": true,
  "key_ops": [
    "verify"
  ]
};
