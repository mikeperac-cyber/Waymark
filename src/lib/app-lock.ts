export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(password);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (!hash) return false;
  return (await hashPassword(password)) === hash;
}