import { z } from "zod";

const TitleField = z.string().trim().min(1, { message: "Title is required" }).max(200);
const ContentField = z
  .string()
  .max(200_000)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const CreateDocSchema = z.object({
  title: TitleField.optional().default("Untitled"),
  content: ContentField.optional(),
});
export type CreateDocInput = z.infer<typeof CreateDocSchema>;

export const UpdateDocSchema = z
  .object({
    title: TitleField.optional(),
    content: ContentField.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateDocInput = z.infer<typeof UpdateDocSchema>;

export type DocDTO = {
  id: string;
  projectId: string;
  title: string;
  content: string | null;
  createdAt: string;
  updatedAt: string;
};
