This is a VS Code [Web Extension](https://code.visualstudio.com/api/extension-guides/web-extensions).

## Develop

    pnpm run open-in-browser

See also [test your web extension](https://code.visualstudio.com/api/extension-guides/web-extensions#test-your-web-extension).

## Known upstream bugs

The `generated` folder doesn't show up in vscode.dev's Explorer due to [a bug](https://github.com/microsoft/vscode-remote-repositories-github/issues/762) in the Remote Repositories extension’s virtual filesystem (not reproducible with `pnpm run open-in-browser`).

### Architecture

There are three levels of turtles:

#### 1. [extension.js](./extension.js) web worker

Since we're in a VS Code web extension (which is being run in a [web worker](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API), we don't have access to Node.js's modules like `fs`. But we can use [`vscode.workspace.fs`](https://code.visualstudio.com/api/references/vscode-api#FileSystem) and [`vscode.Uri`](https://code.visualstudio.com/api/references/vscode-api#Uri).

#### 2. [webview.js](./webview.js) WebviewPanel (server)

The extension calls `vscode.window.createWebviewPanel` and sets its html to the result of `getWebviewContent`.
This webview (effectively also just an iframe) takes the place of Node.js as the place where the server-side code is run, i.e. where the static site generation takes place.

The Webview has some theming CSS set by VS Code. In the HTML, we render a sort of browser-like address bar, a back button and a giant iframe.

APIs we can call here:

- importing JavaScript modules that were set up in `getImportMap`
- `vscode.postMessage` and our utility function `postMessageAndAwaitAnswer`
- `globalThis._fs`

#### 3. iframe (browser)

It is that iframe that takes the role of the browser. The last step is that the output of the static page generation is injected into the iframe. Essentially:

```js
const output = await handleRequest(req).then((res) => res.text());
iframe.srcdoc = output;
```

APIs we can call here are those we set up in the WebViewPanel:

- `window.parent.postMessage`
