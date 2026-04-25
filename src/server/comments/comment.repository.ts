import "server-only";

import { asc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  comments,
  type Comment,
  type NewComment,
} from "@/lib/db/schema/comments";
import { users, type User } from "@/lib/db/schema/users";

export type CommentWithAuthor = Comment & {
  author: Pick<User, "id" | "name" | "email">;
};

export async function listCommentsByIssue(
  issueId: string,
): Promise<CommentWithAuthor[]> {
  const rows = await db
    .select({
      id: comments.id,
      issueId: comments.issueId,
      authorId: comments.authorId,
      parentId: comments.parentId,
      content: comments.content,
      createdAt: comments.createdAt,
      updatedAt: comments.updatedAt,
      authorName: users.name,
      authorEmail: users.email,
    })
    .from(comments)
    .innerJoin(users, eq(comments.authorId, users.id))
    .where(eq(comments.issueId, issueId))
    .orderBy(asc(comments.createdAt));

  return rows.map((r) => ({
    id: r.id,
    issueId: r.issueId,
    authorId: r.authorId,
    parentId: r.parentId,
    content: r.content,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    author: { id: r.authorId, name: r.authorName, email: r.authorEmail },
  }));
}

export async function findCommentWithAuthorById(
  id: string,
): Promise<CommentWithAuthor | null> {
  const [row] = await db
    .select({
      id: comments.id,
      issueId: comments.issueId,
      authorId: comments.authorId,
      parentId: comments.parentId,
      content: comments.content,
      createdAt: comments.createdAt,
      updatedAt: comments.updatedAt,
      authorName: users.name,
      authorEmail: users.email,
    })
    .from(comments)
    .innerJoin(users, eq(comments.authorId, users.id))
    .where(eq(comments.id, id))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    issueId: row.issueId,
    authorId: row.authorId,
    parentId: row.parentId,
    content: row.content,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    author: { id: row.authorId, name: row.authorName, email: row.authorEmail },
  };
}

export async function findCommentById(id: string): Promise<Comment | null> {
  const [row] = await db
    .select()
    .from(comments)
    .where(eq(comments.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertComment(data: NewComment): Promise<Comment> {
  const [row] = await db.insert(comments).values(data).returning();
  if (!row) throw new Error("Failed to insert comment");
  return row;
}

export async function updateCommentRow(
  id: string,
  patch: { content: string },
): Promise<Comment | null> {
  const [row] = await db
    .update(comments)
    .set({ content: patch.content, updatedAt: new Date() })
    .where(eq(comments.id, id))
    .returning();
  return row ?? null;
}

export async function deleteCommentRow(id: string): Promise<boolean> {
  const rows = await db
    .delete(comments)
    .where(eq(comments.id, id))
    .returning({ id: comments.id });
  return rows.length > 0;
}
