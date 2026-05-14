import { z } from "zod";

export const OrganizationNameField = z
  .string()
  .trim()
  .min(1, { message: "Workspace name is required" })
  .max(60, { message: "Workspace name must be at most 60 characters" });

export const OrganizationSlugField = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, { message: "Slug must be at least 2 characters" })
  .max(40, { message: "Slug must be at most 40 characters" })
  .refine((v) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v), {
    message:
      "Slug may contain lowercase letters, digits, and dashes (no leading or trailing dash)",
  });

export const UpdateOrganizationSchema = z
  .object({
    name: OrganizationNameField.optional(),
    slug: OrganizationSlugField.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateOrganizationInput = z.infer<typeof UpdateOrganizationSchema>;

export type OrganizationDTO = {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
};
