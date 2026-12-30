import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_BYTES = 32;
const HKDF_SALT = "busyboy-user-settings-v1";
const HKDF_INFO = "ai-gateway-api-key";

export class SettingsEncryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SettingsEncryptionError";
  }
}

function settingsSecret(): string {
  const dedicated = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (dedicated) return dedicated;
  const fallback = process.env.BETTER_AUTH_SECRET?.trim();
  if (fallback) return fallback;
  throw new SettingsEncryptionError(
    "SETTINGS_ENCRYPTION_KEY or BETTER_AUTH_SECRET is required to store API keys",
  );
}

function encryptionKey(): Buffer {
  return Buffer.from(
    hkdfSync("sha256", settingsSecret(), HKDF_SALT, HKDF_INFO, KEY_BYTES),
  );
}

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

function decodeBase64UrlStrict(value: string): Buffer {
  if (!BASE64URL_PATTERN.test(value)) {
    throw new SettingsEncryptionError("Stored API key could not be decrypted");
  }
  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value) {
    throw new SettingsEncryptionError("Stored API key could not be decrypted");
  }
  return decoded;
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 3) {
    throw new SettingsEncryptionError("Stored API key could not be decrypted");
  }
  const [ivPart, tagPart, dataPart] = parts;
  if (!ivPart || !tagPart || !dataPart) {
    throw new SettingsEncryptionError("Stored API key could not be decrypted");
  }

  try {
    const iv = decodeBase64UrlStrict(ivPart);
    const tag = decodeBase64UrlStrict(tagPart);
    const encrypted = decodeBase64UrlStrict(dataPart);
    if (iv.length !== IV_BYTES || tag.length !== AUTH_TAG_BYTES) {
      throw new SettingsEncryptionError("Stored API key could not be decrypted");
    }
    const decipher = createDecipheriv(ALGORITHM, encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
      "utf8",
    );
  } catch (error) {
    if (error instanceof SettingsEncryptionError) throw error;
    throw new SettingsEncryptionError("Stored API key could not be decrypted");
  }
}

export function maskSecretSuffix(plaintext: string): string | null {
  const value = plaintext.trim();
  if (!value) return null;
  return value.slice(-4);
}
