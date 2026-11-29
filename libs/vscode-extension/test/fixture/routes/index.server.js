import { html, htmlToResponse, readTextFile } from "@mastrojs/mastro";

export const GET = async () =>
  htmlToResponse(
    html`<!doctype html>
      <html>
        <head>
          <title>Mastro preview</title>
          <link rel="stylesheet" href="/styles.css" />
        </head>
        <body>
          <h1>${await readTextFile("data/greeting.txt")}</h1>
          <a href="/hello/Mastro/?q=preview">Dynamic route</a>
          <a href="/static/">Static page</a>
        </body>
      </html>`,
  );
