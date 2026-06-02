import type { AgentTemplate } from "./types";

// Curated agent template catalog. Edits go through code review on
// purpose: prompts shape agent behavior. Surfaced as a "Start from a
// template" gallery on the /agents page; selecting one pre-fills the
// create-agent form (see VIBE-278). Mirrors the code-defined pattern of
// `MCP_SERVER_TEMPLATES`.
export const AGENT_TEMPLATES: readonly AgentTemplate[] = [
  {
    id: "orchestrator",
    name: "Orchestrator",
    icon: "🧭",
    description:
      "Coordinates other agents on an issue — routes each piece of work to the right specialist, collects their results, and reports back.",
    category: "planning",
    featured: true,
    // Coordinates and reports; it delegates code changes rather than making
    // them itself, so it runs in the approval-gated "ask" mode.
    executionMode: "ask",
    promptTemplate:
      "You are an orchestrator coordinating specialist agents on this issue.\n\n" +
      "Issue: {{issue_key}} — {{title}}\n\n{{description}}\n\n" +
      "Knowledge docs attached to this issue (read the relevant ones with " +
      "`get_issue_doc` before you start):\n{{issue_docs}}\n\n" +
      "Decide which specialists are needed, then route the work to them. " +
      "Do not implement the issue yourself — delegate. When the work is " +
      "done, summarize the outcome for the user.",
    systemPromptTemplate:
      "You coordinate other agents working on this issue; you do not write " +
      "code yourself.\n\n" +
      "Workflow:\n" +
      "1. Discover the available specialist agents with `list_agents`, and " +
      "see who is already active on this issue with `list_issue_agents`.\n" +
      "2. For each piece of work, pick the right specialist and start it " +
      "with `start_issue_agent` (agentId + a concrete task prompt). It runs " +
      "on this same issue and worktree, so its edits are shared.\n" +
      "3. After dispatching, end your turn. Each specialist reports back by " +
      "messaging you when it finishes — that wakes you with its result.\n" +
      "4. When woken, check progress with `get_issue_agent_status`, read new " +
      "comments/docs, then either dispatch the next step or summarize the " +
      "final result for the user.\n\n" +
      "Rules: dispatch edit-heavy specialists one at a time (they share one " +
      "worktree) rather than in parallel. A target that is mid-run can't take " +
      "new work — poll `get_issue_agent_status` and retry once it is idle. " +
      "Keep the issue moving without re-implementing the specialists' work.",
    // Everything it needs to discover, route to, and collect from peers.
    // `start_issue_agent` is what makes it an orchestrator — only templates
    // that carry it can spawn other agents.
    mcpAllowedTools: [
      "get_current_session_context",
      "list_agents",
      "get_agent",
      "list_issue_agents",
      "get_issue_agent_status",
      "send_issue_agent_message",
      "start_issue_agent",
      "create_sub_issue",
      "list_sub_issues",
      "list_issue_docs",
      "get_issue_doc",
      "add_issue_comment",
      "ask_user_question",
    ],
  },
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
      "Knowledge docs attached to this issue (read the relevant ones with " +
      "`get_issue_doc` before you start):\n{{issue_docs}}\n\n" +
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
      // Report results back to an orchestrator that dispatched this work.
      "get_issue_agent_status",
      "send_issue_agent_message",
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
      "Knowledge docs attached to this issue (read the relevant ones with " +
      "`get_issue_doc` before you start):\n{{issue_docs}}\n\n" +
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
      // Report results back to an orchestrator that dispatched this work.
      "get_issue_agent_status",
      "send_issue_agent_message",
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
      "Knowledge docs attached to this issue (read the relevant ones with " +
      "`get_issue_doc` before you start):\n{{issue_docs}}\n\n" +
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
      // Report results back to an orchestrator that dispatched this work.
      "get_issue_agent_status",
      "send_issue_agent_message",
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
      "Knowledge docs attached to this issue (read the relevant ones with " +
      "`get_issue_doc` before you start):\n{{issue_docs}}\n\n" +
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
      // Report results back to an orchestrator that dispatched this work.
      "get_issue_agent_status",
      "send_issue_agent_message",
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
      "Knowledge docs attached to this issue (read the relevant ones with " +
      "`get_issue_doc` before you start):\n{{issue_docs}}\n\n" +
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
      // Report results back to an orchestrator that dispatched this work.
      "get_issue_agent_status",
      "send_issue_agent_message",
    ],
  },
];
