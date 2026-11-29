const vscode = acquireVsCodeApi();
try {
  const config = document.getElementById("mastro-config");
  const { staticFiles, history } =
    /** @type {{ staticFiles: Record<string, string>, history: string[] }} */ (
      JSON.parse(config?.textContent || "")
    );

  /**
   * @template T
   * @param {{ type: string, path?: string, pattern?: string | string[], files?: GeneratedFile[], encoding?: "utf8" }} msg
   * @returns {Promise<T>}
   */
  const postMessageAndAwaitAnswer = (msg) =>
    new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      /** @param {MessageEvent} event */
      const onMessage = (event) => {
        const { data } = event;
        if (data?.requestId === requestId) {
          window.removeEventListener("message", onMessage);
          if (data.type === "success") {
            resolve(data.response);
          } else if (data.type === "error") {
            const err = Object.assign(Error(data.response), { code: data.code });
            reject(err);
          } else {
            reject(data.response);
          }
        }
      };
      window.addEventListener("message", onMessage);
      vscode.postMessage({ ...msg, requestId });
    });
  /** @param {string} path */
  async function readdir(path) {
    const entries = await /** @type {Promise<[string, number][]>} */ (
      postMessageAndAwaitAnswer({ type: "readdir", path })
    );
    // Only the Dirent fields used by core/fs; methods must be recreated after RPC.
    return entries.map(([name, type]) => ({
      name,
      isDirectory: () => type === 2,
      isSymbolicLink: () => (type & 64) !== 0,
    }));
  }

  globalThis._fs = {
    readdir,
    readFile: /** @type {typeof _fs.readFile} */ (
      (path, options) =>
        postMessageAndAwaitAnswer({ type: "readFile", path, encoding: options?.encoding })
    ),
    findFiles: (pattern) => postMessageAndAwaitAnswer({ type: "findFiles", pattern }),
  };

  // Set up globalThis._fs before importing Mastro: core/fs captures the bridge on load.
  const {
    findRoutes,
    loadRoutes,
    staticPathsFromRoute,
    validateStaticPaths,
    routeHandler,
    urlPathToFilePath,
  } = /** @type {typeof import("./mastro.js")} */ (await import("@mastrojs/mastro"));
  const routeFiles = await findRoutes("routes/**/*.server.js");
  const routes = await loadRoutes(
    routeFiles,
    (name) =>
      import(
        new URL("/" + name.split("/").map(encodeURIComponent).join("/"), document.baseURI).href
      ),
  );
  const handleRequest = routeHandler(routes);

  /**
   * @param {string} str
   * @param {RegExp} regex
   * @param {(match: string, ...args: any[]) => Promise<string>} asyncFn
   */
  const replaceAsync = async (str, regex, asyncFn) => {
    /** @type {Promise<string>[]} */
    const promises = [];
    str.replace(regex, (match, ...args) => {
      promises.push(asyncFn(match, ...args));
      return match;
    });
    const data = await Promise.all(promises);
    return str.replace(regex, () => data.shift() ?? "");
  };

  /** @param {Blob} blob
   * @returns {Promise<string>} */
  const toDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });

  /** @param {string} path
   * @param {string} str */
  const replaceStaticLinksWithDataUrls = (path, str) =>
    replaceAsync(str, /\b(src|href)=(['"])(.*?)\2/gi, async (match, attr, quote, target) => {
      const url = URL.parse(target, "http://localhost" + path);
      const asset = url?.origin === "http://localhost" && staticFiles[url.pathname];
      return asset && !(attr.toLowerCase() === "href" && /\.html?$/i.test(url.pathname))
        ? `${attr}=${quote}${await toDataUrl(await fetch(asset).then((res) => res.blob()))}${quote}`
        : match;
    });

  /** @param {string} str */
  const getTitle = (str) => str.match(/.*<title>([^<]+)/)?.[1];

  /** @param {string} str */
  const insertNavigationInterceptScript = (str) => {
    const script =
      "<script" +
      '>document.addEventListener("click", e => { const link = e.target.closest("a[href]"); if (link) { e.preventDefault(); window.parent.postMessage({ type: "navigate", target: link.getAttribute("href") }, "*"); } });</script' +
      ">";
    return /<head\b[^>]*>/i.test(str)
      ? str.replace(/<head\b[^>]*>/i, (head) => head + script)
      : script + str;
  };

  /** @param {string} path
   * @param {string} output */
  const transformOutput = async (path, output) => {
    vscode.postMessage({ type: "setPanelTitle", title: getTitle(output) || "Preview" });
    const out = await replaceStaticLinksWithDataUrls(path, output);
    return insertNavigationInterceptScript(out);
  };

  const backBtn = /** @type {HTMLButtonElement} */ (document.getElementById("backBtn"));
  const pathInput = /** @type {HTMLInputElement} */ (document.getElementById("pathInput"));
  const iframe = /** @type {HTMLIFrameElement} */ (document.querySelector("iframe"));

  /** @param {string} path */
  const render = async (path) => {
    pathInput.value = path;
    backBtn.disabled = history.length < 1;

    try {
      let url = new URL(path, "http://localhost");
      // Follow local redirects without navigating the webview away from VS Code.
      for (let redirects = 0; redirects < 10; redirects++) {
        const staticPath = url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname;
        const res = staticFiles[staticPath]
          ? await fetch(staticFiles[staticPath])
          : await handleRequest(new Request(url), {
              mode: "server",
              environment: "development",
              extras: [],
              locals: {},
              params: {},
            });
        const location = res.headers.get("Location");
        if (res.status >= 300 && res.status < 400 && location) {
          url = new URL(location, url);
          if (url.origin !== "http://localhost") {
            vscode.postMessage({ type: "openExternal", target: url.href });
            return;
          }
          continue;
        }
        pathInput.value = url.pathname + url.search + url.hash;
        const contentType = res.headers.get("Content-Type") || "";
        if (contentType.startsWith("text/html")) {
          iframe.srcdoc = await transformOutput(pathInput.value, await res.text());
        } else if (contentType.startsWith("image/")) {
          const assetUrl = await toDataUrl(await res.blob());
          iframe.srcdoc = '<img src="' + assetUrl + '">';
        } else {
          const pre = document.createElement("pre");
          pre.textContent = await res.text();
          iframe.srcdoc = pre.outerHTML;
        }
        return;
      }
      throw Error("Too many redirects");
    } catch (e) {
      const pre = document.createElement("pre");
      pre.textContent = "Failed to render page: " + (e instanceof Error ? e.stack : String(e));
      iframe.srcdoc = pre.outerHTML;
    }
  };

  window.addEventListener("message", (event) => {
    const { data } = event;
    if (event.source === iframe.contentWindow && data?.type === "navigate" && data.target) {
      const { target } = data;
      const url = new URL(target, "http://localhost" + pathInput.value);
      if (url.origin !== "http://localhost") {
        vscode.postMessage({ type: "openExternal", target: url.href });
      } else {
        const path = url.pathname + url.search + url.hash;
        vscode.postMessage({ type: "pushHistory", path });
        history.push(path);
        render(path);
      }
    }
  });

  await render(history.at(-1) || "/");

  const form = document.querySelector("form");
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const path = pathInput.value || "/";
    vscode.postMessage({ type: "pushHistory", path });
    history.push(path);
    return render(path);
  });
  backBtn.addEventListener("click", () => {
    vscode.postMessage({ type: "popHistory" });
    history.pop();
    return render(history.at(-1) || "/");
  });

  const generateBtn = document.getElementById("generateBtn");
  generateBtn?.addEventListener("click", async () => {
    generateBtn.setAttribute("disabled", "");
    try {
      vscode.postMessage({ type: "clearOutputChannel" });
      /** @type {Map<string, GeneratedFile>} */
      const files = new Map();
      for (const path of Object.keys(staticFiles)) {
        const outFilePath = urlPathToFilePath(path);
        files.set(outFilePath, { outFilePath });
      }
      for (const route of routes.toReversed()) {
        const { name, pattern } = route;
        try {
          const paths = validateStaticPaths(name, await staticPathsFromRoute(route), pattern);
          for (const path of paths) {
            const url = new URL(path, "http://localhost");
            const outFilePath = urlPathToFilePath(
              url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname,
            );
            if (files.has(outFilePath)) continue;
            const response = await handleRequest(new Request(url), {
              mode: "generator",
              baseUrl: "http://localhost",
              outFolder: "generated",
              onlyPregenerate: false,
              extras: [],
              locals: {},
              params: {},
            });
            if (response.status === 404) continue;
            if (!response.ok) throw Error(`${path} returned HTTP ${response.status}`);
            files.set(outFilePath, { outFilePath, output: await response.bytes() });
          }
        } catch (/** @type {any} */ e) {
          const message = `Failed to generate route ${name}: ${
            e?.message || e?.code || JSON.stringify(e)
          }`;
          vscode.postMessage({ type: "showErrorInOutputChannel", error: message });
        }
      }
      await postMessageAndAwaitAnswer({ type: "generateFiles", files: Array.from(files.values()) });
    } catch (e) {
      console.error(e);
      vscode.postMessage({
        type: "showErrorInOutputChannel",
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      generateBtn.removeAttribute("disabled");
    }
  });
} catch (e) {
  console.error(e);
  vscode.postMessage({ type: "showError", error: String(e) });
}
