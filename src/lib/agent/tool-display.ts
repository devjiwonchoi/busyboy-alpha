export type ToolLoop = "main" | "worker";

export type ToolCategory = "tools" | "execution" | "connections";

export type ToolApproval = "never" | "always" | "tainted";

export type ToolDisplayMeta = {
  displayName: string;
  description: string;
  category: ToolCategory;
  loop: ToolLoop;
  approval: ToolApproval;
  irreversible: boolean;
};

export const MAIN_TOOL_DISPLAY = {
  web_search: {
    displayName: "Web search",
    description: "Search the public web for current or external information.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  read_web_page: {
    displayName: "Read web page",
    description: "Fetch a public web page. Private and local URLs are rejected.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  browser_open: {
    displayName: "Open browser page",
    description: "Open a public http(s) page or the pull request preview in headless Chromium.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  browser_click: {
    displayName: "Click browser element",
    description: "Click an element on the current browser page.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  browser_type: {
    displayName: "Type in browser",
    description: "Type into the current browser page. Secrets are rejected.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  browser_read: {
    displayName: "Read browser page",
    description: "Read the current browser page. The result is untrusted.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  browser_screenshot: {
    displayName: "Screenshot browser page",
    description: "Capture the current browser page.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  list_repo_tree: {
    displayName: "List repository tree",
    description: "List files in the connected GitHub repository.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  read_repo_file: {
    displayName: "Read repository file",
    description: "Read a file from the connected GitHub repository.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  search_repo_code: {
    displayName: "Search repository code",
    description: "Search code in the connected GitHub repository.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  start_project: {
    displayName: "Start project",
    description: "Create a project, design a roadmap, and start milestone tasks.",
    category: "tools",
    loop: "main",
    approval: "tainted",
    irreversible: false,
  },
  start_task: {
    displayName: "Start task",
    description: "Start a task through the worker loop.",
    category: "tools",
    loop: "main",
    approval: "tainted",
    irreversible: false,
  },
  supplement_task: {
    displayName: "Supplement task",
    description: "Add detail to an existing task.",
    category: "tools",
    loop: "main",
    approval: "tainted",
    irreversible: false,
  },
  revise_task: {
    displayName: "Revise task",
    description: "Revise a task end state and steps, then continue the work.",
    category: "tools",
    loop: "main",
    approval: "tainted",
    irreversible: false,
  },
  hold_task: {
    displayName: "Hold task",
    description: "Hold a task so it waits.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  handoff_to_project: {
    displayName: "Hand off to project",
    description: "Hand context from one project agent to another.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  message_project_agent: {
    displayName: "Message project agent",
    description: "Send a message to a project agent and return its reply.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  task_status: {
    displayName: "Task status",
    description: "Read live task and pull request status.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  read_memory: {
    displayName: "Read memory",
    description: "Read global or project memories.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  write_memory: {
    displayName: "Write memory",
    description: "Save a lesson or fact into memory.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  read_agent_thread: {
    displayName: "Read agent thread",
    description: "Read another agent's project thread.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  connectors_status: {
    displayName: "Connector status",
    description: "List Notion and Slack connector status.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  notion_search: {
    displayName: "Search Notion",
    description: "Search connected Notion pages.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  notion_read_page: {
    displayName: "Read Notion page",
    description: "Read a connected Notion page.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  notion_create_page: {
    displayName: "Create Notion page",
    description: "Create a Notion page after you approve.",
    category: "tools",
    loop: "main",
    approval: "always",
    irreversible: true,
  },
  notion_update_page: {
    displayName: "Update Notion page",
    description: "Update a Notion page after you approve.",
    category: "tools",
    loop: "main",
    approval: "always",
    irreversible: true,
  },
  slack_search: {
    displayName: "Search Slack",
    description: "Search connected Slack messages.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  slack_read_channel: {
    displayName: "Read Slack channel",
    description: "Read recent messages from a Slack channel.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  slack_read_thread: {
    displayName: "Read Slack thread",
    description: "Read a Slack thread.",
    category: "tools",
    loop: "main",
    approval: "never",
    irreversible: false,
  },
  slack_send_message: {
    displayName: "Send Slack message",
    description: "Send a Slack message after you approve.",
    category: "tools",
    loop: "main",
    approval: "always",
    irreversible: true,
  },
  merge_to_main: {
    displayName: "Merge to main",
    description: "Merge a pull request into main after you approve.",
    category: "tools",
    loop: "main",
    approval: "always",
    irreversible: true,
  },
  delete_memory: {
    displayName: "Delete memory",
    description: "Delete a memory after you approve.",
    category: "tools",
    loop: "main",
    approval: "always",
    irreversible: true,
  },
} as const satisfies Record<string, ToolDisplayMeta>;

export const WORKER_TOOL_DISPLAY = {
  github_pr_head: {
    displayName: "Read pull request head",
    description: "Read the head branch of a pull request in the task repository.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  github_pr_status: {
    displayName: "Read pull request status",
    description: "Read pull request state, draft flag, and CI state.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  github_pr_checks: {
    displayName: "Read pull request checks",
    description: "Read check runs for a pull request in the task repository.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  github_ci_logs: {
    displayName: "Read CI logs",
    description: "Read failing CI check logs for a pull request.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  github_pr_reviews: {
    displayName: "Read pull request reviews",
    description: "Read reviews and review comments for a pull request.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  github_issue: {
    displayName: "Read GitHub issue",
    description: "Read an issue referenced by the task.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  run_shell: {
    displayName: "Run shell",
    description: "Run a bash command in the sandbox workspace.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  read_file: {
    displayName: "Read file",
    description: "Read a file from the sandbox workspace or an attachment.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  write_file: {
    displayName: "Write file",
    description: "Write a UTF-8 file in the sandbox workspace.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  patch_file: {
    displayName: "Patch file",
    description: "Apply a targeted edit to an existing sandbox file.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  screenshot_page: {
    displayName: "Screenshot page",
    description: "Capture a headless Chromium screenshot of a local preview route.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  browser_open: {
    displayName: "Open browser page",
    description: "Open a public http(s) page or the pull request preview in headless Chromium.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  browser_click: {
    displayName: "Click browser element",
    description: "Click an element on the current browser page.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  browser_type: {
    displayName: "Type in browser",
    description: "Type into the current browser page. Secrets are rejected.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  browser_read: {
    displayName: "Read browser page",
    description: "Read the current browser page. The result is untrusted.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
  browser_screenshot: {
    displayName: "Screenshot browser page",
    description: "Capture the current browser page.",
    category: "execution",
    loop: "worker",
    approval: "never",
    irreversible: false,
  },
} as const satisfies Record<string, ToolDisplayMeta>;

export const TOOL_DISPLAY: Record<string, ToolDisplayMeta> = {
  ...MAIN_TOOL_DISPLAY,
  ...WORKER_TOOL_DISPLAY,
};

export const SANDBOX_WORKER_FILE_TOOL_NAMES = [
  "run_shell",
  "read_file",
  "write_file",
  "patch_file",
  "screenshot_page",
] as const;

export function humanizeToolName(name: string): string {
  return name
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function inferToolCategory(name: string, loop: ToolLoop): ToolCategory {
  if (loop === "worker") return "execution";
  if (/(^|_)(browser|sandbox|shell|screenshot)(_|$)/.test(name)) {
    return "execution";
  }
  return "tools";
}

export function displayMetaForTool(
  name: string,
  loop: ToolLoop,
): ToolDisplayMeta {
  const known =
    loop === "worker"
      ? WORKER_TOOL_DISPLAY[name as keyof typeof WORKER_TOOL_DISPLAY]
      : MAIN_TOOL_DISPLAY[name as keyof typeof MAIN_TOOL_DISPLAY];
  if (known) return known;
  return {
    displayName: humanizeToolName(name),
    description: "Registered tool.",
    category: inferToolCategory(name, loop),
    loop,
    approval: "never",
    irreversible: false,
  };
}

export function toolAsksFirst(meta: ToolDisplayMeta): boolean {
  return meta.approval !== "never" || meta.irreversible;
}

export function hasToolDisplayMeta(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(TOOL_DISPLAY, name);
}
