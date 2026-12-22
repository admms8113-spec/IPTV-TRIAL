import crypto from "node:crypto";

export function signKey(secret, token, exp) {
  return crypto.createHmac("sha256", secret).update(`${token}:${exp}`).digest("hex");
}

export function isValidSignature(secret, token, exp, sig) {
  const given = Buffer.from(sig, "utf8");
  const expected = Buffer.from(signKey(secret, token, exp), "utf8");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export function newToken() {
  return crypto.randomBytes(12).toString("hex");
}

export function trialLink(origin, secret, token, exp) {
  const url = new URL("/trial", origin);
  url.search = new URLSearchParams({ token, exp: String(exp), sig: signKey(secret, token, exp) }).toString();
  return url.toString();
}
