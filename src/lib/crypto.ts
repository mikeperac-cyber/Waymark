const PREFIX = "WAYMARK-ENCRYPTED-V1\n";
const ITERATIONS = 150_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export function isEncryptedBackup(text: string): boolean {
  return text.startsWith(PREFIX);
}

export async function encryptBackup(text: string, password: string): Promise<string> {
  if (password.length < 4) throw new Error("Use a password with at least 4 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(text)),
  );
  return PREFIX + JSON.stringify({
    v: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(encrypted),
  });
}

export async function decryptBackup(text: string, password: string): Promise<string> {
  if (!isEncryptedBackup(text)) throw new Error("That is not an encrypted Waymark backup.");
  try {
    const payload = JSON.parse(text.slice(PREFIX.length)) as {
      salt?: string;
      iv?: string;
      data?: string;
    };
    if (!payload.salt || !payload.iv || !payload.data) throw new Error("Malformed backup.");
    const key = await deriveKey(password, base64ToBytes(payload.salt));
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(payload.iv) },
      key,
      base64ToBytes(payload.data),
    );
    return decoder.decode(decrypted);
  } catch {
    throw new Error("Could not decrypt this backup. Check the password and try again.");
  }
}
