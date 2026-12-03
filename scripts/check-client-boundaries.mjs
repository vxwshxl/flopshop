// Fails the build when server code imports a plain value (a helper function or a
// constant) from a "use client" module.
//
// On the server every export of a "use client" file is a client *reference*, not
// the real thing: a component still renders, but calling a helper throws at
// request time ("Attempted to call orderBalance() from the server…") and the page
// shows "This page didn't load". TypeScript and `next build` both accept it, so
// this check is the only thing that catches it before users do.
//
// Rule of thumb: helpers and constants live in lib/, never beside a client
// component. PascalCase imports (components) and `type` imports are fine.
//
// Usage: node scripts/check-client-boundaries.mjs   (runs before every build)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", ".next", ".git", "scripts", "public", "supabase"]);

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(e.name) && !e.name.endsWith(".d.ts")) files.push(p);
  }
})(root);

const source = new Map(files.map((f) => [f, fs.readFileSync(f, "utf8")]));
// The directive must come first, before any code (comments allowed).
const isClient = (src) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/.test(src);
const clientFiles = new Set(files.filter((f) => isClient(source.get(f))));

function resolve(from, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const ext of ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx"]) {
    const p = base + ext;
    if (source.has(p)) return p;
  }
  return null;
}

// Components are PascalCase; anything else (camelCase helpers, ALL_CAPS constants) is a value.
const isComponentName = (n) => /^[A-Z]/.test(n) && !/^[A-Z0-9_]+$/.test(n);

const problems = [];
for (const file of files) {
  if (clientFiles.has(file)) continue;
  const src = source.get(file);
  const re = /import\s+(type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[1]) continue; // `import type …`
    const target = resolve(file, m[3]);
    if (!target || !clientFiles.has(target)) continue;

    const clause = m[2];
    const names = [];
    const def = clause.match(/^([A-Za-z_$][\w$]*)/);
    if (def) names.push(def[1]);
    const ns = clause.match(/\*\s+as\s+([\w$]+)/);
    if (ns) names.push(`* as ${ns[1]}`);
    const braces = clause.match(/\{([\s\S]*)\}/);
    if (braces) {
      for (let n of braces[1].split(",")) {
        n = n.trim();
        if (!n || n.startsWith("type ")) continue;
        names.push(n.split(/\s+as\s+/).pop());
      }
    }
    const bad = names.filter((n) => !isComponentName(n));
    if (bad.length) {
      const line = src.slice(0, m.index).split("\n").length;
      problems.push(
        `  ${path.relative(root, file)}:${line}  imports ${bad.join(", ")} from "use client" module ${path.relative(root, target)}`
      );
    }
  }
}

if (problems.length) {
  console.error(
    `✗ Server code imports values from "use client" modules. On the server these are client\n` +
      `  references, so calling them throws at request time. Move them into lib/ (no directive)\n` +
      `  and import them from there in both places:\n\n${problems.join("\n")}\n`
  );
  process.exit(1);
}
console.log(`✓ client boundaries ok (${clientFiles.size} client modules checked)`);
