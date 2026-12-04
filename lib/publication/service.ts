import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createPublicationToken, isPublicationTokenShape } from "./token";

/**
 * Publication (ADR-0022): one unlisted read-only link per item. Adding a target type means one more
 * FK column on `Publication`, one more union member here and one more key in `TARGET_COLUMNS`.
 */
export type PublicationTarget =
  | { type: "news_item"; id: string }
  | { type: "lesson"; id: string };

interface TargetColumn {
  whereUnique: (id: string) => Prisma.PublicationWhereUniqueInput;
  // `connect` throws P2025 when the item does not exist, even if SQLite foreign keys are off
  connect: (id: string) => Omit<Prisma.PublicationCreateInput, "token">;
}

const TARGET_COLUMNS: Record<PublicationTarget["type"], TargetColumn> = {
  news_item: {
    whereUnique: (id) => ({ newsItemId: id }),
    connect: (id) => ({ newsItem: { connect: { id } } }),
  },
  lesson: {
    whereUnique: (id) => ({ roadmapItemId: id }),
    connect: (id) => ({ roadmapItem: { connect: { id } } }),
  },
};

function toWhereUnique(target: PublicationTarget): Prisma.PublicationWhereUniqueInput {
  return TARGET_COLUMNS[target.type].whereUnique(target.id);
}

function toConnect(target: PublicationTarget): Omit<Prisma.PublicationCreateInput, "token"> {
  return TARGET_COLUMNS[target.type].connect(target.id);
}

function toTarget(row: { newsItemId: string | null; roadmapItemId: string | null }): PublicationTarget | null {
  if (row.newsItemId) return { type: "news_item", id: row.newsItemId };
  if (row.roadmapItemId) return { type: "lesson", id: row.roadmapItemId };
  return null;
}

/** Returns the item's token, creating one on first publish. Publishing twice keeps the same link. */
export async function publish(target: PublicationTarget): Promise<string> {
  const row = await prisma.publication.upsert({
    where: toWhereUnique(target),
    update: {},
    create: { token: createPublicationToken(), ...toConnect(target) },
    select: { token: true },
  });
  return row.token;
}

/** Deletes the link so it stops working at once. Returns false when the item was not published. */
export async function unpublish(target: PublicationTarget): Promise<boolean> {
  const { count } = await prisma.publication.deleteMany({ where: toWhereUnique(target) });
  return count > 0;
}

export async function getPublicationToken(target: PublicationTarget): Promise<string | null> {
  const row = await prisma.publication.findUnique({
    where: toWhereUnique(target),
    select: { token: true },
  });
  return row?.token ?? null;
}

/** Maps a token from `/p/<token>` to its item; null for malformed, unknown or revoked tokens. */
export async function resolvePublication(token: string): Promise<PublicationTarget | null> {
  if (!isPublicationTokenShape(token)) return null;
  const row = await prisma.publication.findUnique({
    where: { token },
    select: { newsItemId: true, roadmapItemId: true },
  });
  return row ? toTarget(row) : null;
}
