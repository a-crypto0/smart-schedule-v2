// scripts/role-smoke.js
/* eslint-env node */

const HTML_PATHS = ["/login", "/dashboard", "/calendar", "/settings"];

async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, text };
}

async function smokeHtml(baseUrl) {
  for (const path of HTML_PATHS) {
    const response = await fetch(`${baseUrl}${path}`);
    const text = await response.text();
    const isHtml = text.includes("<html") || text.includes("__next");
    console.log(`SMOKE remote-html ${path} ${response.status}`);
    if (response.status < 200 || response.status >= 400 || !isHtml) {
      throw new Error(`Remote HTML smoke failed for ${path}: status=${response.status}, html=${isHtml}`);
    }
  }
}

async function signInWithPassword(apiKey, loginId, password) {
  const email = `${loginId}@center.local`;
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`;
  const response = await postJson(url, { email, password, returnSecureToken: true });
  if (response.status !== 200) {
    throw new Error(`Firebase sign-in failed for ${loginId}: status=${response.status}`);
  }
  const json = JSON.parse(response.text);
  if (typeof json.idToken !== "string") {
    throw new Error(`Firebase sign-in did not return an idToken for ${loginId}.`);
  }
  return json.idToken;
}

async function smokeRoleApis(baseUrl, apiKey, roles, core) {
  const checks = core.getExpectedApiChecks();
  for (const roleConfig of roles) {
    const idToken = await signInWithPassword(apiKey, roleConfig.loginId, roleConfig.password);
    for (const check of checks) {
      const response = await postJson(`${baseUrl}${check.path}`, check.body, {
        authorization: `Bearer ${idToken}`,
      });
      const expected = check.expectedStatusByRole[roleConfig.role];
      console.log(`SMOKE role-api ${roleConfig.role} ${check.path} ${response.status}`);
      if (response.status !== expected) {
        throw new Error(
          `Role smoke failed for ${roleConfig.role} ${check.path}: expected=${expected}, actual=${response.status}, body=${response.text.slice(0, 200)}`,
        );
      }
    }
  }
}

async function main() {
  const roleSmokeCore = (await import("./role-smoke-core.js")).default;
  const strictRoles = process.argv.includes("--strict-roles");
  const labelArg = process.argv.find((arg) => arg.startsWith("--target="));
  const targetLabel = (labelArg?.slice("--target=".length) || process.env.SMOKE_TARGET || "unspecified").toLowerCase();
  if (!["preview", "production", "local", "unspecified"].includes(targetLabel)) {
    throw new Error("SMOKE_TARGET or --target must be one of: preview, production, local.");
  }
  const baseUrl = roleSmokeCore.normalizeBaseUrl(
    process.env.SMOKE_BASE_URL ?? process.env.VERCEL_PREVIEW_URL ?? process.env.NEXT_PUBLIC_APP_URL,
  );
  if (!baseUrl) {
    const message = "Set SMOKE_BASE_URL or VERCEL_PREVIEW_URL to run remote smoke.";
    if (strictRoles) throw new Error(message);
    console.warn(`WARN remote smoke skipped: ${message}`);
    return;
  }

  console.log(`SMOKE target=${targetLabel} baseUrl=${baseUrl}`);
  await smokeHtml(baseUrl);

  const apiKey = process.env.SMOKE_FIREBASE_API_KEY ?? process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const roleConfig = roleSmokeCore.collectRoleCredentials(process.env);
  if (!apiKey || roleConfig.roles.length === 0 || roleConfig.missing.length > 0) {
    const message = [
      !apiKey ? "missing SMOKE_FIREBASE_API_KEY or NEXT_PUBLIC_FIREBASE_API_KEY" : null,
      roleConfig.missing.length > 0 ? `missing role env: ${roleConfig.missing.join(", ")}` : null,
    ].filter(Boolean).join("; ");
    if (strictRoles) throw new Error(message);
    console.warn(`WARN role API smoke skipped: ${message}`);
    return;
  }

  await smokeRoleApis(baseUrl, apiKey, roleConfig.roles, roleSmokeCore);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
