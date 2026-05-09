import { z } from "zod";

const NameSchema = z.string().trim().min(1, { message: "Name is required" }).max(80);
// Same upper bound as the search input on the issues page so saved views
// can never exceed what the user can actually type into the search box.
const JqlSchema = z.string().max(2000);

export const CreateIssueViewSchema = z.object({
  name: NameSchema,
  jql: JqlSchema.optional().default(""),
});
export type CreateIssueViewInput = z.infer<typeof CreateIssueViewSchema>;

export const UpdateIssueViewSchema = z
  .object({
    name: NameSchema.optional(),
    jql: JqlSchema.optional(),
    position: z.number().int().min(0).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateIssueViewInput = z.infer<typeof UpdateIssueViewSchema>;

export type IssueViewDTO = {
  id: string;
  projectId: string;
  name: string;
  jql: string;
  position: number;
  createdAt: string;
  updatedAt: string;
};
