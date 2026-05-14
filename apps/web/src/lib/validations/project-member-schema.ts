import { z } from "zod";

export const ProjectMemberRoleSchema = z.enum(["admin", "editor", "viewer"]);
export type ProjectMemberRole = z.infer<typeof ProjectMemberRoleSchema>;

export const AddProjectMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: ProjectMemberRoleSchema.default("editor"),
});
export type AddProjectMemberInput = z.infer<typeof AddProjectMemberSchema>;

export const UpdateProjectMemberSchema = z.object({
  role: ProjectMemberRoleSchema,
});
export type UpdateProjectMemberInput = z.infer<typeof UpdateProjectMemberSchema>;

export type ProjectMemberDTO = {
  userId: string;
  email: string;
  name: string;
  role: ProjectMemberRole;
  createdAt: string;
};
