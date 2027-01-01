"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { after, before, test } = require("node:test");
const app = require("../server");

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test("serves the landing page and health status", async () => {
  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Your voice/);
  assert.equal((await fetch(`${baseUrl}/styles.css`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/app.js`)).status, 200);

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.status, "ok");
  assert.equal(healthBody.databaseConfigured, healthBody.supabase.clientReady);
  assert.equal(typeof healthBody.supabase.serverKeyPresent, "boolean");
  assert.equal(typeof healthBody.supabase.serverKeyPrefix, "string");
  const configuredKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (configuredKey) {
    assert.ok(!JSON.stringify(healthBody).includes(configuredKey), "health response must not expose the server key");
  }
});

test("initializes the Supabase client with the new secret key format", () => {
  const script = `
    const app = require("./server");
    const server = app.listen(0, async () => {
      try {
        const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/health");
        process.stdout.write(JSON.stringify(await response.json()));
      } finally {
        server.close();
      }
    });
  `;
  const output = execFileSync(process.execPath, ["-e", script], {
    cwd: require("node:path").join(__dirname, ".."),
    env: {
      ...process.env,
      SUPABASE_URL: "https://jdyfwmnjmfectvexwnii.supabase.co",
      SUPABASE_SECRET_KEY: "sb_secret_test-value"
    },
    encoding: "utf8"
  });
  const healthBody = JSON.parse(output);
  assert.equal(healthBody.supabase.serverKeyPrefix, "sb_secret_");
  assert.equal(healthBody.supabase.clientReady, true);
  assert.ok(!output.includes("sb_secret_test-value"), "health response must not expose the server key");
});

test("rejects invalid feedback before database access", async () => {
  const response = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "A", email: "not-an-email", message: "short" })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Name must be between/);
});

test("reports feedback read failures with safe Supabase diagnostics", async () => {
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  const loggedErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => loggedErrors.push(args);
  let response;
  try {
    response = await fetch(`${baseUrl}/api/feedback`);
  } finally {
    console.error = originalConsoleError;
  }

  if (!health.databaseConfigured) {
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /SUPABASE_URL/);
  } else if (response.status === 200) {
    assert.equal(response.status, 200);
    assert.ok(Array.isArray((await response.json()).feedback));
  } else {
    assert.equal(response.status, 500);
    assert.equal((await response.json()).error, "An unexpected server error occurred.");
    const diagnostics = loggedErrors[0]?.[1];
    assert.equal(typeof diagnostics.message, "string");
    assert.equal(typeof diagnostics.name, "string");
    assert.ok(diagnostics.httpStatus === 0 || Number.isInteger(diagnostics.httpStatus));
    assert.equal(typeof diagnostics.requestReachedSupabase, "boolean");
    const configuredKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (configuredKey) {
      assert.ok(!JSON.stringify(diagnostics).includes(configuredKey), "diagnostics must not expose the server key");
    }
  }
});

test("valid submissions report missing database configuration without writing", async (t) => {
  const health = await (await fetch(`${baseUrl}/api/health`)).json();
  if (health.databaseConfigured) {
    t.skip("A configured database could persist a test submission.");
    return;
  }

  const response = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Alex Morgan",
      email: "alex@example.com",
      message: "The experience was clear and easy to use."
    })
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /SUPABASE_URL/);
});
