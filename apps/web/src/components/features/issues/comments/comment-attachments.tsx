"use client";

import type { UploadDTO } from "@/lib/validations/upload-schema";

type Props = {
  attachments: UploadDTO[];
};

// Thumbnail grid for a posted comment's image attachments. Each thumb links
// to the full-size image (served by GET /api/v1/uploads/[id]).
export function CommentAttachments({ attachments }: Props) {
  if (attachments.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((a) => (
        <a
          key={a.id}
          href={a.url}
          target="_blank"
          rel="noreferrer noopener"
          className="block overflow-hidden rounded border border-border transition hover:opacity-90"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={a.url}
            alt={a.filename}
            className="max-h-48 max-w-[16rem] object-cover"
          />
        </a>
      ))}
    </div>
  );
}
