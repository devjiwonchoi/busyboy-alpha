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
  const spacing = [0, 4, 8, 12, 16, 24, 32];
  const fontSizes = [13, 16, 17, 28];
  const fontWeights = [400, 700];
  const radii = [0, 8, 16];
  const lineHeight: Record<number, number> = {
    28: 28 * 1.15,
    17: 24,
    16: 22,
    13: 18,
  };
  const violations: DesignViolation[] = [];

  const near = (value: number, allowed: number[], tolerance = 0.6) =>
    allowed.some((item) => Math.abs(value - item) <= tolerance);

  const parsePx = (value: string): number | null => {
    if (!value || value === "normal" || value === "auto" || value === "none") return null;
    if (!value.endsWith("px")) return null;
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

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

  const hasDirectText = (element: Element): boolean => {
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return true;
    }
    return false;
  };

  const isTransparent = (color: [number, number, number, number] | null) =>
    !color || color[3] === 0;

  const rootStyle = getComputedStyle(document.documentElement);
  const probe = document.createElement("span");
  probe.setAttribute("data-design-rules-probe", "true");
  document.body.appendChild(probe);

  const resolve = (cssValue: string) => {
    probe.style.color = "";
    probe.style.color = cssValue;
    return parseColor(getComputedStyle(probe).color);
  };

  const tokenColors: Array<[number, number, number, number]> = [];
  for (let index = 0; index < rootStyle.length; index += 1) {
    const name = rootStyle.item(index);
    if (!name.startsWith("--ui-")) continue;
    if (/space|text|leading|weight|tracking|radius|tap|page|icon|shadow/.test(name)) continue;
    const raw = rootStyle.getPropertyValue(name).trim();
    if (!raw || raw.endsWith("px") || raw.endsWith("em") || /^\d/.test(raw)) continue;
    const resolved = resolve(`var(${name})`);
    if (resolved) tokenColors.push(resolved);
  }

  const accent = resolve("var(--ui-accent)");
  const primary = resolve("var(--ui-primary)");

  const colorAllowed = (value: string) => {
    const parsed = parseColor(value);
    if (isTransparent(parsed)) return true;
    if (!parsed) return false;
    return tokenColors.some((token) => colorsClose(parsed, token));
  };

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

    const spacingProps = [
      ["paddingTop", "padding-top"],
      ["paddingRight", "padding-right"],
      ["paddingBottom", "padding-bottom"],
      ["paddingLeft", "padding-left"],
      ["marginTop", "margin-top"],
      ["marginRight", "margin-right"],
      ["marginBottom", "margin-bottom"],
      ["marginLeft", "margin-left"],
      ["rowGap", "row-gap"],
      ["columnGap", "column-gap"],
    ] as const;
    const typed = element.computedStyleMap?.();
    for (const [property, cssName] of spacingProps) {
      const specified = typed?.get(cssName);
      if (specified && String(specified) === "auto") continue;
      const raw = style[property];
      if (raw === "normal" || raw === "auto") continue;
      const parsed = parsePx(raw);
      if (parsed === null) {
        push(element, cssName, raw, spacing.join("/"));
        continue;
      }
      if (!near(parsed, spacing)) {
        push(element, cssName, `${parsed}px`, spacing.map((item) => `${item}px`).join(", "));
      }
    }

    if (hasDirectText(element) || element.matches("input, textarea, select, button")) {
      const size = parsePx(style.fontSize);
      if (size === null || !near(size, fontSizes, 0.2)) {
        push(element, "font-size", style.fontSize, fontSizes.map((item) => `${item}px`).join(", "));
      } else {
        const expected = lineHeight[Math.round(size)];
        const leading = parsePx(style.lineHeight);
        if (expected && (leading === null || Math.abs(leading - expected) > 0.8)) {
          push(element, "line-height", style.lineHeight, `${expected}px for ${Math.round(size)}px`);
        }
      }
      const weight = Number.parseInt(style.fontWeight, 10);
      if (!fontWeights.includes(weight)) {
        push(element, "font-weight", style.fontWeight, "400, 700");
      }
    }

    const corners = [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ];
    const badRadius = corners.find((raw) => {
      const parsed = parsePx(raw);
      return parsed === null ? raw !== "0px" : !near(parsed, radii, 0.2);
    });
    if (badRadius) {
      push(element, "border-radius", corners.join(" "), "0px, 8px, 16px");
    }

    const inputLike = element.matches("input, textarea, select");
    const focused = element.matches(":focus-visible");
    if (element.tagName === "HR") {
      push(element, "divider", "hr", "no divider lines");
    }
    const visibleSides: string[] = [];
    for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
      const width = parsePx(style[`border${side}Width`]) ?? 0;
      const borderStyle = style[`border${side}Style`];
      const color = style[`border${side}Color`];
      if (width <= 0 || borderStyle === "none" || borderStyle === "hidden") continue;
      if (isTransparent(parseColor(color))) continue;
      if (focused) continue;
      if (inputLike && colorAllowed(color)) continue;
      visibleSides.push(`${side.toLowerCase()} ${width}px ${borderStyle} ${color}`);
    }
    if (visibleSides.length > 0) {
      push(
        element,
        "border",
        visibleSides.join("; "),
        inputLike ? "tokenized input border or none" : "no visible border",
      );
    }

    if (!colorAllowed(style.color)) {
      push(element, "color", style.color, "--ui-* token");
    }
    if (!colorAllowed(style.backgroundColor)) {
      push(element, "background-color", style.backgroundColor, "--ui-* token");
    }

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
