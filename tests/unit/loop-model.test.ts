import { describe, expect, it } from "vitest";
import {
  LOOP_PHASE_LABELS,
  LOOP_PHASES,
  isLoopPhase,
  loopPhaseLabel,
  nextLoopPhase,
  normalizeLoopPhase,
  userLoopStage,
  userLoopStageLabel,
} from "@/lib/loop-model";

describe("loop model", () => {
  it("lists the owner's 11 steps in order", () => {
    expect([...LOOP_PHASES]).toEqual([
      "intention",
      "research",
      "plan",
      "align",
      "execute",
      "review",
      "iterate",
      "push",
      "moniterate",
      "ready_for_review",
      "retro",
    ]);
    expect(LOOP_PHASES.map((phase) => LOOP_PHASE_LABELS[phase])).toEqual([
      "Intention",
      "Research",
      "Plan",
      "Align",
      "Execute",
      "Review",
      "Iterate",
      "Push",
      "Moniterate",
      "Ready for review",
      "Retro",
    ]);
  });

  it("maps every internal phase onto the five user-facing stages", () => {
    expect(LOOP_PHASES.map((phase) => [phase, userLoopStage(phase), userLoopStageLabel(phase)])).toEqual([
      ["intention", "align", "Align"],
      ["research", "align", "Align"],
      ["plan", "align", "Align"],
      ["align", "align", "Align"],
      ["execute", "execute", "Execute"],
      ["review", "review", "Review"],
      ["iterate", "review", "Review"],
      ["push", "ship", "Ship"],
      ["moniterate", "ship", "Ship"],
      ["ready_for_review", "ship", "Ship"],
      ["retro", "retro", "Retro"],
    ]);
    expect(userLoopStage("implement")).toBe("execute");
    expect(userLoopStage("self_review")).toBe("review");
    expect(userLoopStage("publish")).toBe("ship");
    expect(userLoopStage("monitor")).toBe("ship");
    expect(userLoopStage("fix_ci")).toBe("ship");
    expect(userLoopStage("unknown")).toBe("align");
  });

  it("maps legacy phase values onto the 11-step model", () => {
    expect(normalizeLoopPhase("implement")).toBe("execute");
    expect(normalizeLoopPhase("self_review")).toBe("review");
    expect(normalizeLoopPhase("publish")).toBe("push");
    expect(normalizeLoopPhase("monitor")).toBe("moniterate");
    expect(normalizeLoopPhase("fix_ci")).toBe("moniterate");
    expect(normalizeLoopPhase("align")).toBe("align");
    expect(normalizeLoopPhase("unknown")).toBeNull();
    expect(isLoopPhase("implement")).toBe(false);
    expect(loopPhaseLabel("fix_ci")).toBe("Moniterate");
  });

  it("advances through research, plan, and align before execute", () => {
    expect(nextLoopPhase("intention")).toBe("research");
    expect(nextLoopPhase("research")).toBe("plan");
    expect(nextLoopPhase("plan")).toBe("align");
    expect(nextLoopPhase("align")).toBe("execute");
  });

  it("sends a failed review back through iterate and a passed review to push", () => {
    expect(nextLoopPhase("execute")).toBe("review");
    expect(nextLoopPhase("review")).toBe("iterate");
    expect(nextLoopPhase("review", { reviewPassed: true })).toBe("push");
    expect(nextLoopPhase("iterate")).toBe("execute");
    expect(nextLoopPhase("push")).toBe("moniterate");
    expect(nextLoopPhase("moniterate")).toBe("ready_for_review");
    expect(nextLoopPhase("ready_for_review")).toBe("retro");
    expect(nextLoopPhase("retro")).toBeNull();
  });
});
