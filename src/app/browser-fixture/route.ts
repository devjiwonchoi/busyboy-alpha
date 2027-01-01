import { isTestAuthEnabled } from "@/lib/env";

export const runtime = "nodejs";

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>BusyBoy browser fixture</title>
  </head>
  <body>
    <h1>BusyBoy browser fixture</h1>
    <button id="verify-flow" type="button">Verify flow</button>
    <p id="status">idle</p>
    <script>
      document.getElementById("verify-flow").addEventListener("click", function () {
        document.getElementById("status").textContent = "verified";
      });
    </script>
  </body>
</html>
`;

export async function GET() {
  if (!isTestAuthEnabled() && process.env.VITEST !== "true") {
    return new Response("Not found", { status: 404 });
  }
  return new Response(HTML, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}
