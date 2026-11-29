const vscode = require("vscode");

/** @param {import("vscode").ExtensionContext} context */
exports.activate = async (context) => {
  context.subscriptions.push(
    vscode.commands.registerCommand("mastro.preview", async () => {
      const rootFolder = vscode.workspace.workspaceFolders?.[0]?.uri;
      if (!rootFolder) {
        vscode.window.showErrorMessage("Working folder not found, open a folder and try again");
        return;
      }
      const basePath = rootFolder.path === "/" ? "" : rootFolder.path;
      const basePathLen = basePath.length;
      const outputChannel = vscode.window.createOutputChannel("Mastro Generate");

      const panel = vscode.window.createWebviewPanel("mastro", "Preview", vscode.ViewColumn.Two, {
        enableScripts: true,
      });
      const { webview } = panel;

      /** @type {string[]} */
      const history = [];
      webview.html = await getWebviewContent(webview, context, rootFolder, basePath, history);
      webview.onDidReceiveMessage(async (msg) => {
        switch (msg.type) {
          case "openExternal": {
            vscode.env.openExternal(vscode.Uri.parse(msg.target));
            return;
          }
          case "pushHistory": {
            history.push(msg.path);
            return;
          }
          case "popHistory": {
            history.pop();
            return;
          }
          case "findFiles": {
            const { pattern, requestId } = msg;
            try {
              const response = (await findFiles(rootFolder, basePath, pattern)).map((uri) =>
                uri.path.slice(basePathLen + 1),
              );
              webview.postMessage({ type: "success", response, requestId });
            } catch (e) {
              webview.postMessage({ type: "error", response: String(e), requestId });
            }
            return;
          }
          case "clearOutputChannel": {
            outputChannel.clear();
            return;
          }
          case "generateFiles": {
            /** @type {GeneratedFile[]} */
            const files = msg.files;
            const generated = vscode.Uri.joinPath(rootFolder, "generated");
            try {
              outputChannel.show(true);
              try {
                await vscode.workspace.fs.delete(generated, { recursive: true });
              } catch (/** @type {any} */ e) {
                if (e?.code !== "FileNotFound") throw e;
              }
              await vscode.workspace.fs.createDirectory(generated);
              await vscode.workspace.fs.writeFile(
                vscode.Uri.joinPath(generated, ".nojekyll"),
                new Uint8Array(0),
              );

              await Promise.all(
                files.map(async (file) => {
                  const { outFilePath, output } = file;
                  const fileUri = vscode.Uri.joinPath(generated, outFilePath);
                  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(fileUri, ".."));
                  return output
                    ? vscode.workspace.fs.writeFile(fileUri, output)
                    : vscode.workspace.fs.copy(
                        vscode.Uri.joinPath(rootFolder, "routes", outFilePath),
                        fileUri,
                      );
                }),
              );
              outputChannel.appendLine(
                'Updated generated/ folder. Click the "Source Control" icon on the left, then click "Commit & Push" to publish your changes.',
              );
              webview.postMessage({ type: "success", requestId: msg.requestId });
            } catch (e) {
              webview.postMessage({ type: "error", response: String(e), requestId: msg.requestId });
            }
            return;
          }
          case "readdir": {
            const { path, requestId } = msg;
            try {
              const response = await vscode.workspace.fs.readDirectory(
                vscode.Uri.joinPath(rootFolder, path),
              );
              webview.postMessage({ type: "success", response, requestId });
            } catch (e) {
              const error = /** @type {import("vscode").FileSystemError} */ (e);
              const response = `readdir failed to find ${path}: ${error?.code || error}`;
              const code = error?.code === "FileNotFound" ? "ENOENT" : error?.code;
              webview.postMessage({ type: "error", code, response, requestId });
            }
            return;
          }
          case "readFile": {
            const { path, encoding, requestId } = msg;
            try {
              const bytes = await vscode.workspace.fs.readFile(
                vscode.Uri.joinPath(rootFolder, path),
              );
              const response = encoding
                ? new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes)
                : bytes;
              webview.postMessage({ type: "success", response, requestId });
            } catch (e) {
              const error = /** @type {import("vscode").FileSystemError} */ (e);
              const response = `readFile failed to find ${path}: ${error?.code || error}`;
              const code = error?.code === "FileNotFound" ? "ENOENT" : error?.code;
              webview.postMessage({ type: "error", code, response, requestId });
            }
            return;
          }
          case "setPanelTitle": {
            panel.title = msg.title;
            return;
          }
          case "showError": {
            vscode.window.showErrorMessage(msg.error);
            return;
          }
          case "showErrorInOutputChannel": {
            outputChannel.appendLine("🔴 " + msg.error);
            outputChannel.show(true);
            return;
          }
        }
      });

      /** @type {import("vscode").Disposable[]} */
      const disposables = [];

      // TODO: perhaps we wouldn't need to redraw the whole webview every time...
      const redrawWebview = () =>
        getWebviewContent(webview, context, rootFolder, basePath, history).then((html) => {
          webview.html = "";
          webview.html = html;
        });
      vscode.workspace.onDidCreateFiles(redrawWebview, undefined, disposables);
      vscode.workspace.onDidDeleteFiles(redrawWebview, undefined, disposables);
      vscode.workspace.onDidRenameFiles(redrawWebview, undefined, disposables);
      vscode.workspace.onDidSaveTextDocument(redrawWebview, undefined, disposables);

      panel.onDidDispose(() => disposables.forEach((d) => d.dispose()));
    }),
  );
};

// Prevent embedded JSON from closing its surrounding script tag.
/** @param {unknown} value */
const stringifyForScriptTag = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");

/**
 * @param {import("vscode").Webview} webview
 * @param {import("vscode").ExtensionContext} context
 * @param {import("vscode").Uri} rootFolder
 * @param {string} basePath
 * @param {string[]} history
 */
const getWebviewContent = async (webview, context, rootFolder, basePath, history) => String.raw`
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>WebviewPanel</title>

    <script type="importmap">
      ${await getImportMap(webview, context, rootFolder, basePath)}
    </script>

    <script id="mastro-config" type="application/json">
      ${stringifyForScriptTag({
        staticFiles: await getStaticFiles(webview, rootFolder, basePath),
        history,
      })}
    </script>
    <script type="module" src="${webview.asWebviewUri(
      vscode.Uri.joinPath(context.extensionUri, "src/webview.js"),
    )}"></script>

    <style>
      html {
        height: 100%;
      }
      body {
        padding: 0;
        min-height: 100%;
      }
      form {
        margin: 0 1em;
        display: flex;
        gap: 0.75em;
        margin: 0.75em 1em;
      }
      #pathInput {
        flex-grow: 1;
        width: 3em;
      }
      #generateBtn {
        margin-left: auto;
      }
      input {
        background-color: transparent;
        color: var(--vscode-editor-foreground);
        font-family: var(--vscode-font-family);
        font-weight: var(--vscode-font-weight);
        font-size: var(--vscode-font-size);
      }
      iframe {
        border: 0;
        height: calc(100vh - 25px);
        width: 100%;
        overflow: hidden;
        background-color: white;
      }
    </style>
  </head>
  <body>
    <form>
      <button id="backBtn" type="button" disabled>←</button>
      <input id="pathInput">
      <button id="generateBtn" type="button">Generate</button>
    </form>
    <iframe sandbox="allow-forms allow-modals allow-scripts"></iframe>
  </body>
</html>
`;

/**
 * @param {import("vscode").Webview} webview
 * @param {import("vscode").ExtensionContext} context
 * @param {import("vscode").Uri} rootFolder
 * @param {string} basePath
 */
const getImportMap = async (webview, context, rootFolder, basePath) => {
  const decoder = new TextDecoder();
  /** @param {string} importMapPath
   * @returns {Promise<Record<string, string>>} */
  const readImports = async (importMapPath) => {
    try {
      const bs = await vscode.workspace.fs.readFile(
        rootFolder.with({ path: basePath + importMapPath }),
      );
      return JSON.parse(decoder.decode(bs))?.imports || {};
    } catch {
      return {};
    }
  };

  /** @type {Record<string, string>} */
  const imports = {
    // @mastrojs/images is not yet supported, as we'd have to do something similar to `replaceStaticLinksWithDataUrls`, but presumably for `<img src="/_images/*`
    "@mastrojs/markdown": "https://esm.sh/@mastrojs/markdown@0.2.5?external=@mastrojs/mastro",
    ...(await readImports("/import_map.json")),
  };
  // The local bundle contains Mastro and the file router, sharing one filesystem bridge.
  imports["@mastrojs/mastro"] = webview
    .asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist/mastro.min.js"))
    .toString();

  for (const uri of await findFiles(rootFolder, basePath, "**/*")) {
    if (uri.path.endsWith(".js")) {
      imports[toUrlPath(uri.path.slice(basePath.length))] = webview.asWebviewUri(uri).toString();
    }
  }
  return stringifyForScriptTag({ imports });
};

/**
 * @param {import("vscode").Webview} webview
 * @param {import("vscode").Uri} rootFolder
 * @param {string} basePath
 */
const getStaticFiles = async (webview, rootFolder, basePath) => {
  /** @type {Record<string, string>} */
  const files = {};
  for (const uri of await findFiles(rootFolder, basePath, "routes/**/*")) {
    if (isStaticFile(uri.path)) {
      files[toUrlPath(uri.path.slice(7 + basePath.length))] = webview.asWebviewUri(uri).toString();
    }
  }
  return files;
};

/**
 * @param {import("vscode").Uri} rootFolder
 * @param {string} basePath
 * @param {string | string[]} pattern
 */
const findFiles = async (rootFolder, basePath, pattern) => {
  // once https://github.com/microsoft/vscode/issues/249197 is fixed, this whole
  // function can be replaced with `vscode.workspace.findFiles(pattern)`

  // for now, this poor replacement implementation only works on patterns of the form:
  // `**/*`
  // `routes/**/*`
  // `routes/**/*.server.js`
  // `data/posts/*.md`

  if (Array.isArray(pattern)) {
    throw Error(`findFiles in the vscode extension doesn't support arrays yet`);
  }

  /** @param {string} path */
  const readDir = async (path) => {
    try {
      const entries = await vscode.workspace.fs.readDirectory(
        rootFolder.with({ path: basePath + path || "/" }),
      );
      return entries
        .filter(([name]) => !name.startsWith("."))
        .map(
          ([name, type]) => /** @type {[string, vscode.FileType]} */ ([`${path}/${name}`, type]),
        );
    } catch (e) {
      console.warn(e);
      return [];
    }
  };

  pattern = pattern.startsWith("/") ? pattern : "/" + pattern;
  const segments = pattern.split("/");
  const fileNamePattern = segments.pop();
  if (!fileNamePattern) return [];

  /** @param {string} dirPath
   * @returns {Promise<string[]>} */
  const traverse = async (dirPath) => {
    const paths = [];
    for (const [name, type] of await readDir(dirPath)) {
      if (type === vscode.FileType.File) {
        paths.push(name);
      } else if (type === vscode.FileType.Directory) {
        paths.push(...(await traverse(name)));
      }
    }
    return paths;
  };

  const files =
    segments.at(-1) === "**"
      ? await traverse(segments.slice(0, -1).join("/"))
      : await readDir(segments.join("/")).then((entries) => entries.map(([name]) => name));

  return files
    .filter((name) =>
      fileNamePattern.startsWith("*")
        ? name.endsWith(fileNamePattern.slice(1))
        : name.slice(name.lastIndexOf("/") + 1) === fileNamePattern,
    )
    .sort()
    .map((name) => rootFolder.with({ path: basePath + name }));
};

/** @param {string} path */
const toUrlPath = (path) => path.split("/").map(encodeURIComponent).join("/");

/** @param {string} p */
const isStaticFile = (p) => !/\.(ts|server\.js)$/i.test(p);
