import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tailwindcss from "eslint-plugin-tailwindcss";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    settings: {
      tailwindcss: {
        cssConfigPath: "./src/app/globals.css",
      },
    },
    plugins: {
      tailwindcss,
    },
    rules: {
      "tailwindcss/no-arbitrary-value": "error",
      "tailwindcss/no-custom-classname": [
        "error",
        {
          whitelist: [
            "app-shell",
            "app-main",
            "app-nav",
            "nav-item",
            "nav-badge",
            "column",
            "page-header",
            "page-header-bar",
            "page-header-back",
            "page-header-label",
            "page-header-action",
            "page-header-title",
            "page-title",
            "page-title-row",
            "page-title-sentence",
            "scroll-area",
            "scroll-area-viewport",
            "scroll-area-content",
            "scroll-area-fade",
            "chat-stream",
            "chat-jump-latest",
            "code-output",
            "page-footer",
            "sticky-action",
            "sticky-clearance",
            "list-row",
            "trail",
            "subpage",
            "subpage-status",
            "sections",
            "section-title",
            "section-title-icon",
            "tap-row",
            "composer-pill",
            "composer-field",
            "markdown-message",
            "reply-status-text",
            "busyboy-spin",
            "status-spin",
            "task-running-dot",
            "font-ui-strong",
            "sr-only",
            "pb-safe",
            "h-safe",
            "skip-undo-toast",
            "status-icon",
            "status-done",
            "status-running",
            "status-pending",
            "status-stalled",
            "status-failed",
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "src/app/.well-known/**",
  ]),
]);

export default eslintConfig;
