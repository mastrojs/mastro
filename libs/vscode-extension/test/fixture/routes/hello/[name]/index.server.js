import { html, htmlToResponse } from "@mastrojs/mastro";

export const getStaticPaths = () => ["/hello/Mastro/"];

export const GET = (req, ctx) =>
  htmlToResponse(
    html`<h1>Hello ${ctx.params.name}</h1>
      <p>${new URL(req.url).searchParams.get("q")}</p>`,
  );
