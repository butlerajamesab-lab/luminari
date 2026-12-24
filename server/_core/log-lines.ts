import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import ts from "typescript";

/** Reads our own source, for error-lines.test.ts only. Nothing in the running server loads this file. */

export type log_line = { file: string; line: number; found: string };

/** Routes a person's request reaches that the tRPC router doesn't lead to. */
const OTHER_ROUTES = [
  "_core/express-admin-middleware.ts", "_core/session-middleware.ts", "_core/sdk.ts", "_core/invite-only-gate.ts",
  "routes/civic-map-router.ts", "routes/offices-router.ts", "routes/docket.ts", "routes/civic-genome-export-router.ts",
  "routes/invite-redemption-router.ts", "routes/prism-verification-router.ts", "routes/atlas-proxy-router.ts",
  "routes/atlas-domain3-receipt-router.ts", "upload-route.ts", "export-route.ts", "export-production-route.ts",
  "whole-case/route.ts", "hard-delete-canonical.ts",
];

/** Parts of an error that never carry its sentence. */
const SAFE_PARTS = new Set(["name", "code", "status", "failure_class"]);

/** Fields that hold what a person wrote, sent or is called. */
const PERSONAL_FIELDS = new Set([
  "filename", "fileName", "file_name", "originalname", "s3Key", "s3_key", "s3Url", "storage_key", "storageKey",
  "title", "description", "content", "textContent", "text_content", "text", "body", "message", "email", "phone", "address", "query", "params", "openId", "open_id",
]);
/** "name" is a person's only when it's read from one of these. */
const PEOPLE = /(?:^|\.)(?:session|user|profile|person|owner|account)$/i;

const parse = (file: string) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);

function imported_files(source: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    let from: string | undefined;
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) from = node.moduleSpecifier.text;
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) from = node.arguments[0].text;
    if (from?.startsWith(".")) {
      const base = resolve(dirname(source.fileName), from).replace(/\.js$/, "");
      const file = [base, `${base}.ts`, `${base}/index.ts`].find(path => existsSync(path) && statSync(path).isFile());
      if (file) found.push(file);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Every server file a person's request can run through. */
export function files_a_request_reaches(server_folder: string): string[] {
  const seen = new Set<string>();
  const waiting = [resolve(server_folder, "routers.ts"), ...OTHER_ROUTES.map(file => resolve(server_folder, file))];
  while (waiting.length) {
    const file = waiting.pop()!;
    if (seen.has(file) || !file.startsWith(server_folder)) continue;
    seen.add(file);
    waiting.push(...imported_files(parse(file)));
  }
  return [...seen].sort();
}

const holds_name = (name: ts.BindingName, text: string) => name.getText() === text;

/** Where a name was made: the closest catch, function or const above it. */
function origin(name: ts.Identifier): "caught" | ts.Expression | null {
  for (let at: ts.Node = name.parent; at; at = at.parent) {
    if (ts.isCatchClause(at) && at.variableDeclaration && holds_name(at.variableDeclaration.name, name.text)) return "caught";
    if (ts.isFunctionLike(at) && at.parameters.some(entry => holds_name(entry.name, name.text))) {
      const handler = ts.isCallExpression(at.parent) && ts.isPropertyAccessExpression(at.parent.expression) ? at.parent.expression.name.text : "";
      return /^(catch|on|once)$/.test(handler) || /err(or)?$/i.test(name.text) ? "caught" : null;
    }
    if (ts.isBlock(at) || ts.isSourceFile(at)) {
      for (const statement of at.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        const made = statement.declarationList.declarations.find(entry => holds_name(entry.name, name.text));
        if (made) return made.initializer ?? (/err(or)?$/i.test(name.text) ? "caught" : null);
      }
    }
  }
  return null;
}

/** An error, or something built from one, that isn't its kind. */
function carries_error(node: ts.Node, depth = 0): boolean {
  if (ts.isCallExpression(node) && node.expression.getText() === "error_kind") return false;
  if (ts.isTypeOfExpression(node)) return false;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) return false;
  // A settled promise keeps its error under "reason".
  if (ts.isPropertyAccessExpression(node) && node.name.text === "reason" && /(?:result|outcome|settled)s?$/i.test(node.expression.getText())) return true;
  if (ts.isPropertyAccessExpression(node)) return !SAFE_PARTS.has(node.name.text) && carries_error(node.expression, depth);
  if (ts.isFunctionLike(node)) return false;
  if (ts.isPropertyAssignment(node)) return carries_error(node.initializer, depth);
  if (ts.isIdentifier(node)) {
    const made = origin(node);
    return made === "caught" || (made !== null && depth < 3 && carries_error(made, depth + 1));
  }
  return ts.forEachChild(node, child => carries_error(child, depth) || undefined) ?? false;
}

const is_whole_value = (node: ts.Expression): boolean => {
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) return is_whole_value(node.expression);
  if (ts.isElementAccessExpression(node)) return true;
  if (ts.isCallExpression(node)) return node.expression.getText() === "JSON.stringify" && is_whole_value(node.arguments[0]);
  if (!ts.isIdentifier(node)) return false;
  const made = origin(node);
  return !(made !== null && made !== "caught" && (ts.isStringLiteralLike(made) || ts.isTemplateExpression(made) || ts.isNumericLiteral(made)));
};

/** A field, a piece cut from it, or a sentence built around it. Not a count, a check or the answer of another function. */
function gives_text(node: ts.Expression): boolean {
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) return gives_text(node.expression);
  if (ts.isBinaryExpression(node)) return /^(?:\+|\?\?|\|\|)$/.test(node.operatorToken.getText());
  if (ts.isCallExpression(node)) return ts.isPropertyAccessExpression(node.expression)
    && /^(?:slice|substring|substr|trim|toLowerCase|toUpperCase|replace|normalize)$/.test(node.expression.name.text);
  return ts.isPropertyAccessExpression(node) || ts.isTemplateExpression(node) || ts.isIdentifier(node);
}

/** A field that holds a person's words, by its own name or by way of a name it was given. A piece cut from one counts too. */
function personal_field(node: ts.Node, depth = 0): string | null {
  if (ts.isCallExpression(node) && node.expression.getText() === "error_kind") return null;
  if (ts.isPropertyAccessExpression(node) && node.name.text === "length") return null;
  if (ts.isPropertyAccessExpression(node) && PERSONAL_FIELDS.has(node.name.text)) return node.getText();
  // By way of a name, only the field itself counts: case_id from req.body.case_id is a number, not the body.
  if (depth > 0 && ts.isPropertyAccessExpression(node) && !(node.name.text === "name" && PEOPLE.test(node.expression.getText()))) return null;
  if (ts.isPropertyAccessExpression(node) && node.name.text === "name" && PEOPLE.test(node.expression.getText())) return node.getText();
  if (ts.isIdentifier(node) && PERSONAL_FIELDS.has(node.text) && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)
    && !(ts.isPropertyAccessExpression(node.parent))) return node.text;
  if (ts.isIdentifier(node) && depth < 3 && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
    && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)) {
    const made = origin(node);
    if (made !== null && made !== "caught" && gives_text(made)) return personal_field(made, depth + 1);
  }
  return ts.forEachChild(node, child => personal_field(child, depth) ?? undefined) ?? null;
}

/** Log lines that print an error's own sentence, a whole value, or a field that holds a person's words. */
export function unsafe_log_lines(server_folder: string, files = files_a_request_reaches(server_folder), read = parse): log_line[] {
  const found: log_line[] = [];
  for (const file of files) {
    const source = read(file);
    const add = (node: ts.Node, what: string) => found.push({
      file: relative(server_folder, file), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, found: what,
    });
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText() === "console") {
        for (const argument of node.arguments) {
          if (carries_error(argument)) { add(argument, `an error's own words: ${argument.getText().slice(0, 80)}`); continue; }
          const field = personal_field(argument);
          if (field) { add(argument, `a person's words: ${field}`); continue; }
          if (is_whole_value(argument)) { add(argument, `a whole value: ${argument.getText()}`); continue; }
          if (ts.isObjectLiteralExpression(argument)) {
            for (const entry of argument.properties) if (ts.isSpreadAssignment(entry)) add(entry, `a whole value: ${entry.getText()}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}
