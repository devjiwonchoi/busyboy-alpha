import { describe, expect, it } from "vitest";
import { asSchema } from "ai";
import "../helpers";
import {
  classificationSchema,
  decompositionSchema,
  stepResultSchema,
} from "@/lib/agent/provider";

type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  anyOf?: JsonSchema[];
  enum?: unknown[];
  items?: JsonSchema;
};

function allowsNull(schema: JsonSchema | undefined): boolean {
  if (!schema) return false;
  if (schema.type === "null") return true;
  if (Array.isArray(schema.type) && schema.type.includes("null")) return true;
  return Boolean(schema.anyOf?.some((entry) => allowsNull(entry)));
}

async function jsonSchemaOf(schema: unknown): Promise<JsonSchema> {
  const resolved = asSchema(schema as never);
  return (await resolved.jsonSchema) as JsonSchema;
}

function expectOpenAiStrictObject(schema: JsonSchema) {
  expect(schema.type).toBe("object");
  const properties = Object.keys(schema.properties ?? {});
  expect(properties.length).toBeGreaterThan(0);
  expect([...(schema.required ?? [])].sort()).toEqual([...properties].sort());
}

describe("OpenAI strict structured output schemas", () => {
  it("requires every classification property and allows null optional fields", async () => {
    const schema = await jsonSchemaOf(classificationSchema);
    expectOpenAiStrictObject(schema);
    expect(allowsNull(schema.properties?.confirmAction)).toBe(true);
    expect(allowsNull(schema.properties?.reply)).toBe(true);
    expect(allowsNull(schema.properties?.targetTaskId)).toBe(true);
    expect(schema.properties?.kind?.enum).toEqual(
      expect.arrayContaining(["revise_task", "task_status"]),
    );
  });

  it("requires every decomposition property and allows null projectName", async () => {
    const schema = await jsonSchemaOf(decompositionSchema);
    expectOpenAiStrictObject(schema);
    expect(allowsNull(schema.properties?.projectName)).toBe(true);
  });

  it("requires every step result property and allows null finding", async () => {
    const schema = await jsonSchemaOf(stepResultSchema);
    expectOpenAiStrictObject(schema);
    expect(allowsNull(schema.properties?.finding)).toBe(true);
    expect(schema.required).toContain("tokens");
  });
});
