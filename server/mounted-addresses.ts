import { METHODS } from "node:http";
import type { Application } from "express";

type RouterLayer = {
  name: string;
  regexp: RegExp & { fast_slash?: boolean };
  route?: { path: string | RegExp | Array<string | RegExp>; methods: Record<string, boolean> };
  handle: { stack?: RouterLayer[] };
};

export type MountedAddress = { method: string; path: string; source: string };

/** Express keeps the address of `app.use("/api/trpc", …)` only as a pattern. */
function use_path(layer: RouterLayer): string {
  if (layer.regexp.fast_slash) return "";
  return layer.regexp.source
    .replace(/^\^/, "")
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, "")
    .replace(/\\(.)/g, "$1");
}

/** `app.all` is kept as one entry for every method there is. */
const method_names = (methods: Record<string, boolean>) =>
  methods._all || METHODS.every(method => methods[method.toLowerCase()]) ? ["ALL"] : Object.keys(methods).map(method => method.toUpperCase());

function read_layers(layers: RouterLayer[], prefix: string): MountedAddress[] {
  return layers.flatMap(layer => {
    if (layer.route) {
      const { path, methods } = layer.route;
      return [path].flat().flatMap(part =>
        method_names(methods).map(method => ({
          method,
          path: `${prefix}${part}`.replace(/(.)\/$/, "$1"),
          source: "route",
        })));
    }
    const path = prefix + use_path(layer);
    if (layer.handle.stack) return read_layers(layer.handle.stack, path);
    return path ? [{ method: "USE", path, source: "handler" }] : [];
  });
}

/**
 * Every address the running server answers, read from the server itself. A
 * handler that only guards the routes under it isn't an address of its own.
 */
export function mounted_addresses(app: Application): MountedAddress[] {
  const found = read_layers((app as unknown as { _router: { stack: RouterLayer[] } })._router.stack, "")
    .filter(({ path }) => path !== "*");
  const unique = [...new Map(found.map(address => [`${address.method} ${address.path}`, address])).values()];
  return unique
    .filter(({ method, path }) => method !== "USE" || !unique.some(other => other.method !== "USE" && (other.path === path || other.path.startsWith(`${path}/`))))
    .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
