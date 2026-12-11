// Converts capitalized relation names in schema.prisma to lowercase
// Only touches lines that are actual relations (to-one with @relation, or to-many arrays pointing to model names)
const fs = require("fs");

const SCALAR_TYPES = new Set([
  "String", "Int", "Float", "Boolean", "DateTime", "Json", "BigInt",
  "Decimal", "Bytes"
]);

const SCALAR_ARRAYS = new Set([
  "String[]", "Int[]", "Float[]", "Boolean[]", "DateTime[]", "Json[]",
  "BigInt[]", "Decimal[]", "Bytes[]"
]);

const content = fs.readFileSync("prisma/schema.prisma", "utf8");
const lines = content.split("\n");

// First pass: collect all model names
const modelNames = new Set();
for (const line of lines) {
  const m = line.match(/^model\s+(\w+)\s*\{/);
  if (m) modelNames.add(m[1]);
}

const out = lines.map((line) => {
  const trimmed = line.replace(/\r$/, "");
  // Match: <whitespace> <Name> <Type>? or <Type>[] with optional rest
  // Type can be "ModelName" or "ModelName?" or "ModelName[]"
  const m = trimmed.match(/^(\s+)(\w+)(\s+)(\w+)(\?|\[\])?(\s+.*)?$/);
  if (!m) return line;

  const [, indent, fieldName, space, typeName, suffix, rest] = m;

  // Skip scalar fields
  if (SCALAR_TYPES.has(typeName)) return line;
  if (suffix && SCALAR_ARRAYS.has(typeName + suffix)) return line;

  // Check if the type is a known model name (relation)
  if (!modelNames.has(typeName)) return line;

  // Convert first char of fieldName to lowercase
  const lowerName = fieldName[0].toLowerCase() + fieldName.slice(1);
  return indent + lowerName + space + typeName + (suffix || "") + (rest || "");
});

fs.writeFileSync("prisma/schema.prisma", out.join("\n"));
console.log("Schema relations converted to lowercase. Models found: " + modelNames.size);
