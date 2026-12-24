/** Simple client-side PIN hash for demo mode. Server/Supabase will use bcrypt later. */
export async function hashPin(pin: string, salt = "travis-demo-salt"): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyPin(
  pin: string,
  hash: string | null | undefined,
): Promise<boolean> {
  if (!hash) return true;
  const attempt = await hashPin(pin);
  return attempt === hash;
}
