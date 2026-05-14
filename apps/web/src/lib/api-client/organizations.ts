import type {
  OrganizationDTO,
  UpdateOrganizationInput,
} from "@/lib/validations/organization-schema";

import { apiFetch } from "./fetch";

export function updateOrganizationRequest(
  id: string,
  input: UpdateOrganizationInput,
): Promise<OrganizationDTO> {
  return apiFetch<OrganizationDTO>(
    `/api/v1/organizations/${encodeURIComponent(id)}`,
    { method: "PATCH", json: input },
  );
}
