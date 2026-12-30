import { afterEach, describe, expect, it } from "vitest";
import "../helpers";
import {
  decryptSecret,
  encryptSecret,
  maskSecretSuffix,
  SettingsEncryptionError,
} from "@/lib/settings-crypto";

describe("settings encryption", () => {
  const originalDedicated = process.env.SETTINGS_ENCRYPTION_KEY;
  const originalAuth = process.env.BETTER_AUTH_SECRET;

  afterEach(() => {
    if (originalDedicated === undefined) {
      delete process.env.SETTINGS_ENCRYPTION_KEY;
    } else {
      process.env.SETTINGS_ENCRYPTION_KEY = originalDedicated;
    }
    if (originalAuth === undefined) {
      delete process.env.BETTER_AUTH_SECRET;
    } else {
      process.env.BETTER_AUTH_SECRET = originalAuth;
    }
  });

  it("round-trips a secret with AES-256-GCM", () => {
    const plaintext = "vck_live_example_key_abcd";
    const encrypted = encryptSecret(plaintext);
    expect(encrypted).not.toContain(plaintext);
    expect(encrypted.split(".")).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(plaintext);
    expect(encryptSecret(plaintext)).not.toBe(encrypted);
  });

  function flipFirstBit(encoded: string): string {
    const bytes = Buffer.from(encoded, "base64url");
    expect(bytes.length).toBeGreaterThan(0);
    bytes[0] ^= 0x01;
    return bytes.toString("base64url");
  }

  function nonCanonicalAlias(encoded: string): string {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const decoded = Buffer.from(encoded, "base64url");
    const last = encoded.at(-1);
    for (const char of alphabet) {
      if (char === last) continue;
      const candidate = `${encoded.slice(0, -1)}${char}`;
      if (
        candidate !== encoded &&
        Buffer.from(candidate, "base64url").equals(decoded)
      ) {
        return candidate;
      }
    }
    throw new Error("expected an unused-bit base64url alias");
  }

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptSecret("vck_live_example_key_abcd");
    const [iv, tag, data] = encrypted.split(".");
    expect(iv && tag && data).toBeTruthy();

    const flippedCiphertext = flipFirstBit(data!);
    const flippedTag = flipFirstBit(tag!);
    expect(Buffer.from(flippedCiphertext, "base64url")).not.toEqual(
      Buffer.from(data!, "base64url"),
    );
    expect(Buffer.from(flippedTag, "base64url")).not.toEqual(
      Buffer.from(tag!, "base64url"),
    );

    const tamperedCiphertext = `${iv}.${tag}.${flippedCiphertext}`;
    const tamperedTag = `${iv}.${flippedTag}.${data}`;
    expect(tamperedCiphertext).not.toBe(encrypted);
    expect(tamperedTag).not.toBe(encrypted);
    expect(() => decryptSecret(tamperedCiphertext)).toThrow(SettingsEncryptionError);
    expect(() => decryptSecret(tamperedTag)).toThrow(SettingsEncryptionError);

    const aliasedCiphertext = `${iv}.${tag}.${nonCanonicalAlias(data!)}`;
    const aliasedTag = `${iv}.${nonCanonicalAlias(tag!)}.${data}`;
    expect(Buffer.from(aliasedCiphertext.split(".")[2]!, "base64url")).toEqual(
      Buffer.from(data!, "base64url"),
    );
    expect(Buffer.from(aliasedTag.split(".")[1]!, "base64url")).toEqual(
      Buffer.from(tag!, "base64url"),
    );
    expect(() => decryptSecret(aliasedCiphertext)).toThrow(SettingsEncryptionError);
    expect(() => decryptSecret(aliasedTag)).toThrow(SettingsEncryptionError);
  });

  it("prefers SETTINGS_ENCRYPTION_KEY over BETTER_AUTH_SECRET", () => {
    process.env.SETTINGS_ENCRYPTION_KEY = "dedicated-settings-encryption-key";
    const encrypted = encryptSecret("vck_live_example_key_abcd");
    process.env.SETTINGS_ENCRYPTION_KEY = "another-settings-encryption-key-xx";
    expect(() => decryptSecret(encrypted)).toThrow(SettingsEncryptionError);
  });

  it("returns the last four characters for masking", () => {
    expect(maskSecretSuffix("vck_live_example_key_abcd")).toBe("abcd");
    expect(maskSecretSuffix("")).toBeNull();
  });
});
