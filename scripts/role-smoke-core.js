// scripts/role-smoke-core.js
/* eslint-env node */

const ROLES = ["admin", "staff", "coach", "worker"];
const ROLE_ENV_PREFIX = {
  admin: "SMOKE_ADMIN",
  staff: "SMOKE_STAFF",
  coach: "SMOKE_COACH",
  worker: "SMOKE_WORKER",
};

function normalizeBaseUrl(value) {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  return value.trim().replace(/\/+$/, "");
}

function collectRoleCredentials(env) {
  const roles = [];
  const missing = [];
  for (const role of ROLES) {
    const prefix = ROLE_ENV_PREFIX[role];
    const loginKey = `${prefix}_LOGIN_ID`;
    const passwordKey = `${prefix}_PASSWORD`;
    const loginId = env[loginKey];
    const password = env[passwordKey];
    if (loginId && password) {
      roles.push({ role, loginId, password });
    } else {
      if (!loginId) missing.push(loginKey);
      if (!password) missing.push(passwordKey);
    }
  }
  return { roles, missing };
}

function getExpectedApiChecks() {
  return [
    {
      method: "POST",
      path: "/api/admin/accounts",
      body: {},
      expectedStatusByRole: { admin: 400, staff: 403, coach: 403, worker: 403 },
    },
    {
      method: "POST",
      path: "/api/clients",
      body: { items: [] },
      expectedStatusByRole: { admin: 400, staff: 400, coach: 403, worker: 403 },
    },
    {
      method: "POST",
      path: "/api/schedules",
      body: { items: [] },
      expectedStatusByRole: { admin: 400, staff: 400, coach: 403, worker: 403 },
    },
  ];
}

module.exports = {
  collectRoleCredentials,
  getExpectedApiChecks,
  normalizeBaseUrl,
};
