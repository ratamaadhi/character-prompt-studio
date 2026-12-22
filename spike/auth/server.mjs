// D29 stage 0b spike server: Better Auth with Google and the Electron plugin on http://localhost:3000.
// Needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and BETTER_AUTH_SECRET in the environment.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { betterAuth } from "better-auth";
import { toNodeHandler } from "better-auth/node";
import { getMigrations } from "better-auth/db/migration";
import { electron } from "@better-auth/electron";

const PORT = 3000;
const BASE_URL = `http://localhost:${PORT}`;
const SCHEME = "promptstudio-spike";

const options = {
  baseURL: BASE_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: new DatabaseSync(process.env.SPIKE_DB ?? "spike-auth.sqlite"),
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    },
  },
  // The Electron client sends `origin: <scheme>:/` from the main process.
  trustedOrigins: [`${SCHEME}:/`],
  plugins: [electron()],
};

const { runMigrations } = await getMigrations(options);
await runMigrations();
const auth = betterAuth(options);
const authHandler = toNodeHandler(auth);

// "/" is where Google sign-in lands (default callbackURL); "/sign-in" is where requestAuth() without a
// provider opens. Both run web.js, which hands the authorization code back to the app.
const page = title => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font:15px system-ui;max-width:560px;margin:48px auto;line-height:1.5">
<h1 style="font-size:20px">${title}</h1><div id="status">Loading…</div>
<script type="module" src="/web.js"></script></body>`;

createServer((req, res) => {
  const { pathname } = new URL(req.url, BASE_URL);
  console.log(req.method, req.url);
  if (pathname.startsWith("/api/auth/")) return authHandler(req, res);
  if (pathname === "/web.js") {
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(readFileSync(new URL("./public/web.js", import.meta.url)));
  }
  if (pathname === "/" || pathname === "/sign-in") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(page(pathname === "/" ? "Prompt Studio — signed in" : "Prompt Studio — sign in"));
  }
  res.writeHead(404).end();
}).listen(PORT, () => console.log(`spike auth server on ${BASE_URL}`));
