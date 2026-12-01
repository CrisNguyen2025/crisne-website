import { randomBytes } from "node:crypto";

/** 24 random bytes = 192 bits, which encode to exactly 32 base64url characters. */
const TOKEN_BYTES = 24;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function createPublicationToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/** Cheap shape check so a malformed token never reaches the database. */
export function isPublicationTokenShape(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}
