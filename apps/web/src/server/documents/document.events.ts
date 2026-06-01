import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { DocumentDTO } from "@/lib/validations/document-schema";

// Document events are keyed by the linked resource id (`linkId`) — for issue
// docs that's the issue id, which is what the `issue-docs` WS stream
// subscribes on. Project/document-linked docs publish under their own
// linkId and simply never match an issue subscription.
export type DocumentEvent =
  | { type: "document.created"; document: DocumentDTO }
  | { type: "document.updated"; document: DocumentDTO }
  | { type: "document.deleted"; documentId: string };

export const documentEventBus = createEventBus<DocumentEvent>(
  "__vibeDocumentListeners",
);

export function subscribeDocuments(
  linkId: string,
  listener: (event: DocumentEvent) => void,
): () => void {
  return documentEventBus.subscribe(linkId, listener);
}

export function publishDocumentEvent(
  linkId: string,
  event: DocumentEvent,
): void {
  documentEventBus.publish(linkId, event);
}
