import { stringify } from "yaml";

import type { WorkflowSpec } from "./spec-schema";

/**
 * Serialize a typed spec back to YAML for save-from-form-view.
 *
 * Important caveat: this round-trips the structured object only, so any
 * comments or trailing whitespace the user had in the source YAML are
 * lost. The form editor surfaces a one-time warning before this path is
 * taken (see CI/CD plan §11.3).
 *
 * `defaultStringType: "QUOTE_DOUBLE"` keeps single-line scripts as quoted
 * scalars; multi-line scripts trigger the library's block scalar emitter,
 * which produces readable `script: |` blocks.
 */
export function serializeWorkflowSpec(spec: WorkflowSpec): string {
  return stringify(spec, {
    indent: 2,
    lineWidth: 0,
    minContentWidth: 0,
    defaultStringType: "QUOTE_DOUBLE",
    defaultKeyType: "PLAIN",
    blockQuote: "literal",
  });
}
