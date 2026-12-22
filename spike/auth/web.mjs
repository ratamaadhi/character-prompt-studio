// Browser side of the spike server pages. On "/sign-in" it starts Google sign-in while keeping the
// app's PKCE state; on "/" it shows the authorization code for manual entry and redirects to the app.
import { createAuthClient } from "better-auth/client";
import { electronProxyClient } from "@better-auth/electron/proxy";

const SCHEME = "promptstudio-spike";
const authClient = createAuthClient({
  baseURL: location.origin,
  plugins: [electronProxyClient({ protocol: { scheme: SCHEME } })],
});
const status = document.getElementById("status");

if (location.pathname === "/sign-in") {
  const query = Object.fromEntries(new URLSearchParams(location.search));
  const button = document.createElement("button");
  button.textContent = "Sign in with Google";
  button.onclick = () => authClient.signIn.social({ provider: "google", callbackURL: `${location.origin}/`, fetchOptions: { query } });
  status.replaceChildren(button);
} else {
  // Read the code before ensureElectronRedirect() clears its cookie.
  const code = authClient.electron.getAuthorizationCode();
  if (code) {
    status.innerHTML = `Opening Prompt Studio… If nothing happens, paste this code into the app:<pre style="white-space:pre-wrap;word-break:break-all;background:#eee;padding:8px"></pre>`;
    status.querySelector("pre").textContent = code;
    authClient.ensureElectronRedirect();
  } else {
    status.textContent = "No pending sign-in. Start it from the app.";
  }
}
