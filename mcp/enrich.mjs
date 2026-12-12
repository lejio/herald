/**
 * ChatGPT / some hosts show only `name(arg, arg)` for MCP info.
 * Fold JSON Schema types, enums, and required flags into each tool's
 * description so the model still sees them.
 */

import { z } from "zod";

function summarizeProp(name, prop, required) {
  if (!prop || typeof prop !== "object") return `- ${name}`;
  const bits = [];
  const typ = Array.isArray(prop.type) ? prop.type.join("|") : prop.type;
  if (typ) bits.push(typ);
  if (prop.enum?.length) bits.push(`enum: ${prop.enum.join(" | ")}`);
  if (prop.minimum != null || prop.maximum != null) {
    bits.push(`range: ${prop.minimum ?? "…"}..${prop.maximum ?? "…"}`);
  }
  if (prop.items) {
    const it = prop.items;
    const itemType = it.enum
      ? `enum ${it.enum.join("|")}`
      : Array.isArray(it.type)
        ? it.type.join("|")
        : it.type || "any";
    bits.push(`items: ${itemType}`);
  }
  if (required) bits.push("required");
  else bits.push("optional");
  const desc = prop.description ? ` — ${prop.description}` : "";
  return `- ${name} (${bits.join(", ")})${desc}`;
}

function schemaToParamBlock(jsonSchema) {
  if (!jsonSchema || typeof jsonSchema !== "object") return "";
  const props = jsonSchema.properties || {};
  const required = new Set(jsonSchema.required || []);
  const keys = Object.keys(props);
  if (!keys.length) return "Parameters: none.";
  const lines = keys.map((k) => summarizeProp(k, props[k], required.has(k)));
  return `Parameters:\n${lines.join("\n")}`;
}

function shapeToZodObject(inputSchema) {
  if (!inputSchema) return z.object({});
  // Already a ZodObject / ZodType with toJSONSchema support
  if (typeof inputSchema?.safeParse === "function") return inputSchema;
  // McpServer registerTool accepts a raw shape { key: ZodType }
  if (typeof inputSchema === "object" && !Array.isArray(inputSchema)) {
    const values = Object.values(inputSchema);
    if (values.length === 0) return z.object({});
    if (values.every((v) => v && typeof v.safeParse === "function")) {
      return z.object(inputSchema);
    }
  }
  return null;
}

/**
 * Mutate registered tools so description includes a Parameters block.
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 */
export function enrichToolDescriptions(server) {
  const tools = server._registeredTools || {};
  for (const [name, tool] of Object.entries(tools)) {
    try {
      const zodObj = shapeToZodObject(tool.inputSchema);
      if (!zodObj) continue;
      const json = z.toJSONSchema(zodObj, { target: "draft-7" });
      // Drop meta noise from the block
      delete json.$schema;
      const block = schemaToParamBlock(json);
      const base = String(tool.description || "").trim();
      if (base.includes("Parameters:\n")) continue;
      tool.description = block ? `${base}\n\n${block}` : base;
      // Keep a copy for tool_help
      tool._pxJsonSchema = json;
      tool._pxParamBlock = block;
    } catch {
      /* leave tool as-is */
    }
  }
}

/**
 * Build a catalog for tool_help from enriched registrations.
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 */
export function buildToolCatalog(server) {
  const tools = server._registeredTools || {};
  return Object.entries(tools)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, tool]) => ({
      name,
      title: tool.title || name,
      description: tool.description || "",
      parameters: tool._pxJsonSchema?.properties
        ? Object.fromEntries(
            Object.entries(tool._pxJsonSchema.properties).map(([k, v]) => [
              k,
              {
                ...(typeof v === "object" ? v : { type: "unknown" }),
                required: (tool._pxJsonSchema.required || []).includes(k),
              },
            ]),
          )
        : {},
      required: tool._pxJsonSchema?.required || [],
    }));
}
