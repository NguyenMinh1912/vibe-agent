import { z } from "zod";

export const IdSchema = z.object({
  id: z.string().uuid({ message: "id must be a UUID" }),
});
export type IdParams = z.infer<typeof IdSchema>;

export const PaginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationSchema>;

export const SortOrderSchema = z.enum(["asc", "desc"]).default("desc");

export const SearchSchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
});
export type SearchQuery = z.infer<typeof SearchSchema>;
