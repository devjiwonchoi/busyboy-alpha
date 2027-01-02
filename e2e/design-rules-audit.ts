export type DesignViolation = {
  screen: string;
  selector: string;
  property: string;
  value: string;
  allowed: string;
};

export type DesignAllowlist = {
  comment?: string;
  mode: "warn" | "error";
  exceptions: Array<{
    comment: string;
    screen?: string;
    selector?: string;
    property?: string;
  }>;
};

export function collectDesignViolations(screen: string): DesignViolation[] {
  const violations: DesignViolation[] = [];

  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  const parseColor = (value: string): [number, number, number, number] | null => {
    if (!context || !value || value === "transparent") return value === "transparent" ? [0, 0, 0, 0] : null;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = "#000000";
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const pixel = context.getImageData(0, 0, 1, 1).data;
    return [pixel[0], pixel[1], pixel[2], pixel[3] / 255];
  };

  const colorsClose = (
    left: [number, number, number, number],
    right: [number, number, number, number],
  ) =>
    Math.abs(left[0] - right[0]) <= 3 &&
    Math.abs(left[1] - right[1]) <= 3 &&
    Math.abs(left[2] - right[2]) <= 3 &&
    Math.abs(left[3] - right[3]) <= 0.05;

  const selectorFor = (element: Element): string => {
    const testId = element.getAttribute("data-testid");
    if (testId) return `[data-testid="${testId}"]`;
    const label = element.getAttribute("aria-label");
    if (label) return `${element.tagName.toLowerCase()}[aria-label="${label}"]`;
    const id = element.id ? `#${element.id}` : "";
    const className =
      typeof element.className === "string" && element.className.trim()
        ? `.${element.className.trim().split(/\s+/).slice(0, 2).join(".")}`
        : "";
    return `${element.tagName.toLowerCase()}${id}${className}`;
  };

  const probe = document.createElement("span");
  probe.setAttribute("data-design-rules-probe", "true");
  document.body.appendChild(probe);

  const resolve = (cssValue: string) => {
    probe.style.color = "";
    probe.style.color = cssValue;
    return parseColor(getComputedStyle(probe).color);
  };

  const accent = resolve("var(--ui-accent)");
  const primary = resolve("var(--ui-primary)");

  const push = (
    element: Element | null,
    property: string,
    value: string,
    allowed: string,
  ) => {
    violations.push({
      screen,
      selector: element ? selectorFor(element) : "screen",
      property,
      value,
      allowed,
    });
  };

  const skipTags = new Set([
    "SCRIPT",
    "STYLE",
    "LINK",
    "META",
    "NOSCRIPT",
    "HEAD",
    "HTML",
    "BR",
    "WBR",
  ]);

  const elements = Array.from(document.body.querySelectorAll("*"));
  const primaryButtons: Element[] = [];

  for (const element of elements) {
    if (skipTags.has(element.tagName)) continue;
    if (element.closest("nextjs-portal, [data-design-rules-probe]")) continue;
    if (element.closest(".sr-only") || element.classList.contains("sr-only")) continue;

    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (style.opacity === "0") continue;

    const interactive = element.matches(
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="switch"], [role="tab"], [role="checkbox"], [role="menuitem"]',
    );
    if (interactive && (rect.width < 44 || rect.height < 44)) {
      push(
        element,
        "tap-target",
        `${Math.round(rect.width)}x${Math.round(rect.height)}`,
        ">= 44x44",
      );
    }

    if (element.matches('button, [role="button"]')) {
      const background = parseColor(style.backgroundColor);
      if (
        background &&
        background[3] > 0.5 &&
        ((accent && colorsClose(background, accent)) ||
          (primary && colorsClose(background, primary)))
      ) {
        primaryButtons.push(element);
      }
    }
  }

  if (primaryButtons.length > 1) {
    push(null, "primary-buttons", String(primaryButtons.length), "at most 1 primary button");
    for (const button of primaryButtons) {
      push(button, "primary-button", selectorFor(button), "at most 1 primary button");
    }
  }

  probe.remove();
  canvas.remove();
  return violations;
}

export function filterAllowlisted(
  violations: DesignViolation[],
  allowlist: DesignAllowlist,
): DesignViolation[] {
  return violations.filter((violation) => {
    return !allowlist.exceptions.some((exception) => {
      if (!exception.comment?.trim()) return false;
      if (exception.screen && !violation.screen.startsWith(exception.screen)) return false;
      if (exception.property && exception.property !== violation.property) return false;
      if (exception.selector && !violation.selector.includes(exception.selector)) return false;
      return Boolean(exception.screen || exception.selector || exception.property);
    });
  });
}

export function formatDesignReport(violations: DesignViolation[]): string {
  if (violations.length === 0) return "design-rules harness: 0 violations";
  const lines = [`design-rules harness: ${violations.length} violations`];
  for (const violation of violations) {
    lines.push(
      `${violation.screen} | ${violation.selector} | ${violation.property} | ${violation.value} | allowed ${violation.allowed}`,
    );
  }
  return lines.join("\n");
}
