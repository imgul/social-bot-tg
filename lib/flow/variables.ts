/** Safe interpolation/condition helpers for graph nodes.
 * No eval, prototype traversal, getters, or dynamic code execution.
 */

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const PATH_PART = /^[A-Za-z0-9_-]{1,80}$/;

export function resolveVariablePath(root: unknown, path: string): unknown {
  const raw = String(path || "").trim();
  if (!raw || raw.length > 240) return undefined;
  const parts = raw.split(".");
  if (parts.length > 12 || parts.some((part) => !PATH_PART.test(part) || FORBIDDEN_KEYS.has(part))) return undefined;
  let value: any = root;
  for (const part of parts) {
    if (value === null || typeof value !== "object" || !Object.prototype.hasOwnProperty.call(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

export function renderTemplate(template: string, data: unknown): string {
  if (typeof template !== "string" || template.length > 20_000) throw new Error("Template must be text no longer than 20,000 characters.");
  return template.replace(/{{\s*([^{}\s]+)\s*}}/g, (_match, path: string) => {
    const value = resolveVariablePath(data, path);
    if (value === undefined) throw new Error(`Template variable "${path}" was not found in the incoming data.`);
    if (value === null) return "";
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  });
}

export function interpolateJsonStrings<T>(value: T, data: unknown, depth = 0): T {
  if (depth > 10) throw new Error("Variable JSON is nested too deeply (maximum 10 levels).");
  if (typeof value === "string") return renderTemplate(value, data) as T;
  if (Array.isArray(value)) return value.map((item) => interpolateJsonStrings(item, data, depth + 1)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, any> = {};
    for (const [key, item] of Object.entries(value as Record<string, any>)) {
      if (FORBIDDEN_KEYS.has(key)) throw new Error(`Variable key "${key}" is not allowed.`);
      out[key] = interpolateJsonStrings(item, data, depth + 1);
    }
    return out as T;
  }
  return value;
}

export type ConditionOperator =
  | "equals" | "not_equals" | "contains" | "not_contains" | "starts_with" | "ends_with"
  | "greater_than" | "greater_or_equal" | "less_than" | "less_or_equal"
  | "is_true" | "is_false" | "is_empty" | "is_not_empty";

export function evaluateCondition(actual: unknown, operator: ConditionOperator, expected: unknown): boolean {
  switch (operator) {
    case "equals": return actual === expected || (actual != null && expected != null && String(actual) === String(expected));
    case "not_equals": return !(actual === expected || (actual != null && expected != null && String(actual) === String(expected)));
    case "contains": return Array.isArray(actual) ? actual.some((v) => String(v) === String(expected)) : typeof actual === "string" && actual.toLowerCase().includes(String(expected ?? "").toLowerCase());
    case "not_contains": return !evaluateCondition(actual, "contains", expected);
    case "starts_with": return typeof actual === "string" && actual.toLowerCase().startsWith(String(expected ?? "").toLowerCase());
    case "ends_with": return typeof actual === "string" && actual.toLowerCase().endsWith(String(expected ?? "").toLowerCase());
    case "greater_than": return Number.isFinite(Number(actual)) && Number.isFinite(Number(expected)) && Number(actual) > Number(expected);
    case "greater_or_equal": return Number.isFinite(Number(actual)) && Number.isFinite(Number(expected)) && Number(actual) >= Number(expected);
    case "less_than": return Number.isFinite(Number(actual)) && Number.isFinite(Number(expected)) && Number(actual) < Number(expected);
    case "less_or_equal": return Number.isFinite(Number(actual)) && Number.isFinite(Number(expected)) && Number(actual) <= Number(expected);
    case "is_true": return actual === true;
    case "is_false": return actual === false;
    case "is_empty": return actual == null || actual === "" || (Array.isArray(actual) && actual.length === 0);
    case "is_not_empty": return !evaluateCondition(actual, "is_empty", expected);
    default: return false;
  }
}

export function parseVariablesObject(value: unknown): Record<string, any> {
  let parsed: any;
  try { parsed = typeof value === "string" ? JSON.parse(value) : value; }
  catch { throw new Error("Fields must be valid JSON."); }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("Fields must be a JSON object.");
  const entries = Object.entries(parsed);
  if (entries.length > 100) throw new Error("Set Variables accepts up to 100 fields.");
  for (const key of Object.keys(parsed)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key) || FORBIDDEN_KEYS.has(key)) {
      throw new Error(`Variable name "${key}" is invalid. Use letters, numbers, and underscores; do not start with a number.`);
    }
  }
  return parsed;
}
