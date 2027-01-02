export const VISUAL_VIEWPORTS = [
  { name: "390", width: 390, height: 844, gutter: 16 },
  { name: "768", width: 768, height: 1024, gutter: 24 },
  { name: "1280", width: 1280, height: 800, gutter: 32 },
] as const;

export const VISUAL_THEMES = ["light", "dark"] as const;

export type VisualFixture = {
  projects: { alpha: string; site: string };
  tasks: {
    setupGuide: { id: string; refNumber: number };
    slack: { id: string; refNumber: number };
    pricing: { id: string; refNumber: number };
    screenshot: { id: string; refNumber: number };
    devGuide: { id: string; refNumber: number };
    readme: { id: string; refNumber: number };
    ghApp: { id: string; refNumber: number };
    daily: { id: string; refNumber: number };
    release: { id: string; refNumber: number };
    signin: { id: string; refNumber: number };
    banner: { id: string; refNumber: number };
  };
  checks: {
    setupTroubleshooting: string | null;
    pricingHuman: string | null;
  };
  steps: { setupInstall: string };
};

export type VisualScreen = {
  name: string;
  golden: string;
  path: (fixture: VisualFixture) => string;
  ready: string;
};

export const VISUAL_SCREENS: VisualScreen[] = [
  { name: "chat", golden: "chat", path: () => "/", ready: "chat" },
  { name: "tasks", golden: "tasks", path: () => "/tasks", ready: "tasks" },
  {
    name: "detail",
    golden: "detail",
    path: (fixture) => `/tasks/${fixture.tasks.setupGuide.refNumber}`,
    ready: "detail",
  },
  {
    name: "detail-verify",
    golden: "detail-verify",
    path: (fixture) => `/tasks/${fixture.tasks.pricing.refNumber}`,
    ready: "detail",
  },
  {
    name: "evidence",
    golden: "evidence",
    path: (fixture) =>
      `/tasks/${fixture.tasks.setupGuide.refNumber}/checks/${fixture.checks.setupTroubleshooting}`,
    ready: "evidence",
  },
  {
    name: "session",
    golden: "session",
    path: (fixture) =>
      `/tasks/${fixture.tasks.setupGuide.refNumber}/steps/${fixture.steps.setupInstall}`,
    ready: "session",
  },
  { name: "settings", golden: "settings", path: () => "/settings", ready: "settings" },
  { name: "usage", golden: "usage", path: () => "/usage", ready: "usage" },
  { name: "memory", golden: "memory", path: () => "/memory", ready: "memory" },
  { name: "password", golden: "password", path: () => "/settings/password", ready: "password" },
  { name: "key", golden: "gateway-key", path: () => "/settings/capabilities", ready: "key" },
];

export const PROTOTYPE_ROUTES: Record<string, string> = {
  chat: "/chat.html",
  tasks: "/tasks.html",
  detail: "/detail.html?id=setup-guide",
  "detail-verify": "/detail.html?id=pricing",
  evidence: "/evidence.html?id=setup-guide&check=c2",
  session: "/session.html?id=setup-guide&step=s2",
  settings: "/settings.html?from=chat",
  usage: "/usage.html",
  memory: "/memory.html",
  password: "/password.html",
  key: "/key.html",
};
