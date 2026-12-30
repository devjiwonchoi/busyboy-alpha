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

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptSecret("vck_live_example_key_abcd");
    const [iv, tag, data] = encrypted.split(".");
    const suffix = data?.endsWith("aa") ? "bb" : "aa";
    const tampered = `${iv}.${tag}.${data?.slice(0, -2)}${suffix}`;
    expect(tampered).not.toBe(encrypted);
    expect(() => decryptSecret(tampered)).toThrow(SettingsEncryptionError);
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
