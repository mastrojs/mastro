/**
 * Shared helper functions that are used both by generator.ts and the vscode extension.
 * @module
 */

import type { Context, Route } from "../index.ts";

export const staticPathsFromRoute = async <E>(route: Route<Context<E>>): Promise<string[]> => {
  if (route.method !== "GET" && route.method !== "all") return [];
  if (typeof route.getStaticPaths === "function") return route.getStaticPaths();
  if (hasRouteParams.test(route.pattern.pathname)) throw Error(route.name + staticPathErrMsg);
  return [route.pattern.pathname.replace(/\\(.)/g, "$1")]; // unescape URLPattern syntax
};
// URLPattern parameters, wildcards, and groups require concrete paths:
const hasRouteParams = /(?<!\\)[:*{(]/;
const staticPathErrMsg = " should provide a getStaticPaths function returning an array of strings.";

export const validateStaticPaths = (name: string, paths: string[], pat?: URLPattern): string[] => {
  const prefix = `${name}#getStaticPaths`;
  const notStringMsg = " must return an array of strings";
  if (!Array.isArray(paths)) throw Error(prefix + notStringMsg);
  for (const path of paths) {
    if (typeof path !== "string") throw Error(prefix + notStringMsg);
    if (path.includes("#") || path.includes("?") || path.includes("\\")) {
      throw Error(`${prefix} must return encoded URL paths. Use encodeURIComponent.`);
    }
    if (pat && !pat.test({ pathname: path })) {
      throw Error(`${prefix} returned ${path}, which does not match its route`);
    }
    const hasExtension = path.slice(path.lastIndexOf("/") + 1).lastIndexOf(".") > 0;
    if (!path.endsWith("/") && !hasExtension && !path.startsWith("/.well-known/")) {
      const advice = /\.server\.(js|ts)$/.test(name)
        ? `Consider renaming ${name} to ${name.replace(/\.server\.(js|ts)$/, ".html.server.$1")}.`
        : "Consider using URL paths ending in .html or /.";
      console.warn(`\nWARNING: ${name} has path ${path} without file extension.
  ${advice}\n`);
    }
  }
  return paths;
};
