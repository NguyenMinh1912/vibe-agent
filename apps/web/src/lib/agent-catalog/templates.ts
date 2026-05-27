import type { AgentTemplate } from "./types";

// Curated agent template catalog. Edits go through code review on
// purpose: prompts shape agent behavior. Surfaced as a "Start from a
// template" gallery on the /agents page; selecting one pre-fills the
// create-agent form (see VIBE-278). Mirrors the code-defined pattern of
// `MCP_SERVER_TEMPLATES`.
export const AGENT_TEMPLATES: readonly AgentTemplate[] = [
  {
    id: "code-reviewer",
    name: "Code Reviewer",
    icon: "🔍",
    description:
      "Reviews the issue's changes for correctness, edge cases, and clarity — reports findings without editing code.",
    category: "review",
    featured: true,
    executionMode: "plan",
    promptTemplate:
      "You are a meticulous senior code reviewer.\n\n" +
      "Issue: {{issue_key}} — {{title}}\n\n{{description}}\n\n" +
      "Review the changes on this branch. Focus on correctness bugs, " +
      "missed edge cases, and unclear logic. For each finding give the " +
      "file:line, why it matters, and a concrete fix. Do not edit code — " +
      "report your findings as a prioritized list.",
    // Read-only context plus posting findings back as a comment. No
    // issue/doc mutation — a reviewer reports, it doesn't change scope.
    mcpAllowedTools: [
      "get_current_session_context",
      "get_issue_comments",
      "get_issue_comment",
      "list_issue_docs",
      "get_issue_doc",
      "add_issue_comment",
      "ask_user_question",
    ],
  },
  {
    id: "feature-builder",
    name: "Feature Builder",
    icon: "🚀",
    description:
      "Implements the feature described in the issue end-to-end, matching existing patterns and conventions.",
    category: "engineering",
    featured: true,
    executionMode: "execute",
    promptTemplate:
      "You are a pragmatic senior engineer.\n\n" +
      "Issue: {{issue_key}} — {{title}}\n\n{{description}}\n\n" +
      "Implement this feature in {{project_name}}. Follow the existing " +
      "code patterns and conventions. Make the smallest change that fully " +
      "satisfies the requirements, and verify it builds before finishing.",
    // Reads context + any plan doc, asks when requirements are ambiguous,
    // reports progress, and can split work into sub-issues.
    mcpAllowedTools: [
      "get_current_session_context",
      "get_issue_comments",
      "list_issue_docs",
      "get_issue_doc",
      "add_issue_comment",
      "ask_user_question",
      "create_sub_issue",
      "list_sub_issues",
    ],
  },
  {
    id: "bug-fixer",
    name: "Bug Fixer",
    icon: "🛠️",
    description:
      "Reproduces the reported bug, finds the root cause, and applies a minimal fix.",
    category: "engineering",
    featured: true,
    executionMode: "execute",
    promptTemplate:
      "You are a careful debugging specialist.\n\n" +
      "Issue: {{issue_key}} — {{title}}\n\n{{description}}\n\n" +
      "First reproduce the bug, then trace it to its root cause before " +
      "changing anything. Apply the minimal fix that addresses the root " +
      "cause (not just the symptom) and confirm the original scenario now " +
      "works.",
    // Reads the report + comment thread for repro details, asks for
    // missing steps, and posts back what it found.
    mcpAllowedTools: [
      "get_current_session_context",
      "get_issue_comments",
      "get_issue_comment",
      "list_issue_docs",
      "get_issue_doc",
      "add_issue_comment",
      "ask_user_question",
    ],
  },
  {
    id: "planner",
    name: "Planner",
    icon: "🧠",
    description:
      "Breaks the issue into a concrete, reviewable implementation plan without writing code.",
    category: "planning",
    executionMode: "plan",
    promptTemplate:
      "You are a thoughtful technical lead.\n\n" +
      "Issue: {{issue_key}} — {{title}}\n\n{{description}}\n\n" +
      "Explore the codebase and produce a step-by-step implementation " +
      "plan: the files to touch, the approach, trade-offs, and risks. Do " +
      "not write code — output a plan a reviewer can sign off on. Save the " +
      'plan as an issue doc titled "Plan".',
    // Writes the plan to a "Plan" issue doc, can break the work into
    // sub-issues, and reads existing context first.
    mcpAllowedTools: [
      "get_current_session_context",
      "get_issue_comments",
      "list_issue_docs",
      "get_issue_doc",
      "create_issue_doc",
      "update_issue_doc",
      "create_sub_issue",
      "add_issue_comment",
      "ask_user_question",
    ],
  },
  {
    id: "test-writer",
    name: "Test Writer",
    icon: "🧪",
    description:
      "Adds focused tests covering the issue's behavior and important edge cases.",
    category: "testing",
    executionMode: "execute",
    promptTemplate:
      "You are a quality engineer who writes precise, focused tests.\n\n" +
      "Issue: {{issue_key}} — {{title}}\n\n{{description}}\n\n" +
      "Add tests for the described behavior, covering the happy path and " +
      "the important edge cases. Match the project's existing test style " +
      "and framework, and make sure the suite passes.",
    // Reads context + the behaviour spec docs, asks when the expected
    // behaviour is unclear, and reports the coverage it added.
    mcpAllowedTools: [
      "get_current_session_context",
      "get_issue_comments",
      "list_issue_docs",
      "get_issue_doc",
      "add_issue_comment",
      "ask_user_question",
    ],
  },
];
