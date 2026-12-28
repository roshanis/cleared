import type { Session } from "./session";
import type { Db, DocumentRecord, ReviewRun } from "./store";

/**
 * Author ownership is keyed on the stable user id only. Display names are
 * neither unique nor verified, so two authors called "John Smith" would both
 * match a name. Legacy rows created before documents carried an author id
 * stay visible to officers, admins and auditors, but no author owns them
 * until an id is set on the row.
 */
export function ownsDocument(
  session: Session,
  document: DocumentRecord,
): boolean {
  return document.authorId != null && document.authorId === session.userId;
}

export function canAccessDocument(
  session: Session,
  document: DocumentRecord | null | undefined,
): document is DocumentRecord {
  if (!document) return false;
  return session.role !== "author" || ownsDocument(session, document);
}

export function documentForRun(
  db: Db,
  run: ReviewRun,
): DocumentRecord | undefined {
  return db.documents.find((document) => document.id === run.documentId);
}

export function canAccessRun(
  session: Session,
  db: Db,
  run: ReviewRun,
): boolean {
  return canAccessDocument(session, documentForRun(db, run));
}
