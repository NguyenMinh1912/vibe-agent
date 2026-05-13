import { z } from "zod";

const StepNameSchema = z.string().trim().min(1).max(100);
const ScriptSchema = z.string().min(1).max(64_000);
const WorkingDirSchema = z.string().trim().min(1).max(1024);
const BranchSchema = z.string().trim().min(1).max(255);
const EnvSchema = z.record(z.string().min(1).max(255), z.string().max(8192));

const BaseStepSchema = z.object({
  name: StepNameSchema,
  workingDir: WorkingDirSchema.optional(),
  env: EnvSchema.optional(),
  continueOnError: z.boolean().optional().default(false),
});

export const ScriptStepSchema = BaseStepSchema.extend({
  type: z.literal("script"),
  script: ScriptSchema,
});
export type ScriptStep = z.infer<typeof ScriptStepSchema>;

export const SshStepSchema = BaseStepSchema.extend({
  type: z.literal("ssh"),
  // Credential is referenced by name within the project. The server
  // resolves to an id at run time; rename is blocked while referenced.
  credential: z.string().trim().min(1).max(100),
  script: ScriptSchema,
});
export type SshStep = z.infer<typeof SshStepSchema>;

export const StepSchema = z.discriminatedUnion("type", [
  ScriptStepSchema,
  SshStepSchema,
]);
export type Step = z.infer<typeof StepSchema>;

export const WorkflowSpecSchema = z.object({
  name: z.string().trim().min(1).max(255),
  branch: BranchSchema,
  steps: z.array(StepSchema).min(1).max(50),
});
export type WorkflowSpec = z.infer<typeof WorkflowSpecSchema>;
