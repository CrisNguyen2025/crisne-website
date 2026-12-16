import { createHash } from "node:crypto";
import { auth } from "@/auth";
import { isOwnerEmail } from "@/lib/auth/owner-access";

function isDevOwnerBypass(): boolean {
  return process.env.NODE_ENV === "development" && process.env.DEV_OWNER_BYPASS === "true";
}

function hashOwnerId(raw: string): string {
  return createHash("sha256")
    .update(raw.trim().toLowerCase())
    .digest("hex")
    .slice(0, 16);
}

/** Resolves an opaque Owner key on the server, or `null` for Visitors/signed-out callers. */
export async function getDigestOwnerKey(): Promise<string | null> {
  if (isDevOwnerBypass()) {
    return hashOwnerId("dev-owner-bypass");
  }
  try {
    const session = await auth();
    const email = session?.user?.email;
    if (!email || !isOwnerEmail(email)) {
      return null;
    }
    return hashOwnerId(email);
  } catch {
    return null;
  }
}
