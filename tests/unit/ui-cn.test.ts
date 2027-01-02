import { describe, expect, it } from "vitest";
import { cn } from "@/ui/cn";

describe("cn", () => {
  it("lets later token classes override earlier ones", () => {
    expect(cn("px-ui-4", "px-4")).toBe("px-4");
    expect(cn("min-h-tap", "min-h-control")).toBe("min-h-control");
    expect(cn("gap-ui-3", "gap-4")).toBe("gap-4");
    expect(cn("text-ui-meta", "text-ui-body")).toBe("text-ui-body");
    expect(cn("rounded-ui-lg", "rounded-ui")).toBe("rounded-ui");
    expect(cn("font-ui-strong", "font-normal")).toBe("font-normal");
    expect(cn("leading-ui-body", "leading-none")).toBe("leading-none");
    expect(cn("max-w-ui-page", "max-w-ui-column")).toBe("max-w-ui-column");
  });

  it("keeps type size and text color together", () => {
    expect(cn("text-ui-body", "text-muted-foreground")).toBe(
      "text-ui-body text-muted-foreground",
    );
  });
});
