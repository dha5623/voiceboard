"use strict";

require("dotenv").config();

const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { createClient } = require("@supabase/supabase-js");

const app = express();
const port = Number.parseInt(process.env.PORT || "3000", 10);
const rawSupabaseUrl = process.env.SUPABASE_URL?.trim() || "";
const supabaseSecretKey = (
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  ""
).trim();
const keyVariable = process.env.SUPABASE_SECRET_KEY?.trim()
  ? "SUPABASE_SECRET_KEY"
  : process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    ? "SUPABASE_SERVICE_ROLE_KEY"
    : null;

function isLegacyServiceRoleKey(key) {
  const parts = key.split(".");
  if (parts.length !== 3 || !parts[1]) return false;

  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return claims.role === "service_role";
  } catch {
    return false;
  }
}

function classifyServerKey(key) {
  if (key.startsWith("sb_secret_") && key.length > "sb_secret_".length) {
    return { prefix: "sb_secret_" };
  }
  if (key.startsWith("sb_publishable_")) {
    return { prefix: "sb_publishable_" };
  }
  if (isLegacyServiceRoleKey(key)) {
    return { prefix: "legacy_service_role_jwt" };
  }
  return { prefix: key ? "unrecognized" : "missing" };
}

function normalizeSupabaseUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

const supabaseUrl = normalizeSupabaseUrl(rawSupabaseUrl);
const supabaseHost = supabaseUrl ? new URL(supabaseUrl).host : null;
const serverKey = classifyServerKey(supabaseSecretKey);
let supabase = null;
if (supabaseUrl && supabaseSecretKey && serverKey.prefix !== "sb_publishable_") {
  try {
    supabase = createClient(supabaseUrl, supabaseSecretKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
  } catch (error) {
    console.error("Supabase client initialization failed:", {
      name: error.name || "Error"
    });
  }
}
const databaseConfigured = Boolean(supabase);
const supabaseDiagnostics = {
  urlConfigured: Boolean(rawSupabaseUrl),
  urlValid: Boolean(supabaseUrl),
  projectHost: supabaseHost,
  serverKeyPresent: Boolean(supabaseSecretKey),
  serverKeyPrefix: serverKey.prefix,
  keyVariable,
  clientReady: databaseConfigured
};

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      connectSrc: ["'self'", "https://*.supabase.co"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: null
    }
  }
}));
app.use(express.json({ limit: "10kb", strict: true }));

const submissionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many submissions. Please try again in a little while." }
});

function ensureDatabaseConfigured(_req, res, next) {
  if (!supabase) {
    return res.status(503).json({
      error: "Supabase is not ready. Set SUPABASE_URL and SUPABASE_SECRET_KEY to a valid project URL and server secret key."
    });
  }
  next();
}

function validateFeedback(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object." };
  }

  const { name, email, message } = body;
  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80) {
    return { error: "Name must be between 2 and 80 characters." };
  }
  if (typeof email !== "string" || email.trim().length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { error: "A valid email address is required." };
  }
  if (typeof message !== "string" || message.trim().length < 10 || message.trim().length > 2000) {
    return { error: "Feedback must be between 10 and 2000 characters." };
  }

  return {
    value: {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      message: message.trim()
    }
  };
}

function redactDiagnosticText(value) {
  if (typeof value !== "string") return "";

  let message = value;
  if (supabaseSecretKey) {
    message = message.split(supabaseSecretKey).join("[REDACTED_KEY]");
  }
  return message
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b(Bearer|Basic)\s+\S+/gi, "$1 [REDACTED]")
    .replace(/\b(apikey|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/\b(sb_secret|sb_publishable)_[A-Za-z0-9_-]+/g, "$1_[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_JWT]")
    .slice(0, 500);
}

function createSupabaseRequestError(operation, result) {
  const error = result.error || {};
  const status = Number.isInteger(result.status) ? result.status : null;
  return {
    isSupabaseRequestError: true,
    operation,
    message: typeof error.message === "string" ? error.message : "Supabase request failed",
    name: typeof error.name === "string" ? error.name : "SupabaseError",
    code: typeof error.code === "string" && error.code ? error.code : null,
    status,
    requestReachedSupabase: status !== null && status > 0
  };
}

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    databaseConfigured,
    supabase: supabaseDiagnostics,
    timestamp: new Date().toISOString()
  });
});

app.get("/api/feedback", ensureDatabaseConfigured, async (req, res, next) => {
  const requestedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isInteger(requestedLimit) && requestedLimit >= 1 && requestedLimit <= 50
    ? requestedLimit
    : 12;

  try {
    const result = await supabase
      .from("feedback")
      .select("id, name, message, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(limit);
    if (result.error) {
      return next(createSupabaseRequestError("GET /api/feedback", result));
    }
    res.json({ feedback: result.data, count: result.count });
  } catch (error) {
    next(error);
  }
});

app.post("/api/feedback", submissionLimiter, async (req, res, next) => {
  const validation = validateFeedback(req.body);
  if (validation.error) return res.status(400).json({ error: validation.error });
  if (!supabase) {
    return res.status(503).json({
      error: "Supabase is not ready. Set SUPABASE_URL and SUPABASE_SECRET_KEY to a valid project URL and server secret key."
    });
  }

  try {
    const databaseResult = await supabase
      .from("feedback")
      .insert(validation.value)
      .select("id, name, message, created_at")
      .single();
    if (databaseResult.error) {
      return next(createSupabaseRequestError("POST /api/feedback", databaseResult));
    }
    res.status(201).json({ feedback: databaseResult.data });
  } catch (error) {
    next(error);
  }
});

app.use(express.static(path.join(__dirname, "public"), {
  etag: true,
  maxAge: process.env.NODE_ENV === "production" ? "1h" : 0
}));

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});

app.use((error, _req, res, _next) => {
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body contains invalid JSON." });
  }
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body is too large." });
  }
  console.error(error.isSupabaseRequestError ? "Supabase request failed:" : "Request failed:", {
    operation: error.operation || null,
    message: redactDiagnosticText(error.message) || "No error message provided",
    name: redactDiagnosticText(error.name) || "Error",
    code: redactDiagnosticText(error.code) || null,
    httpStatus: Number.isInteger(error.status) ? error.status : null,
    requestReachedSupabase: typeof error.requestReachedSupabase === "boolean"
      ? error.requestReachedSupabase
      : null
  });
  res.status(500).json({ error: "An unexpected server error occurred." });
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`VoiceBoard is listening on http://localhost:${port}`);
    console.info("Supabase configuration:", supabaseDiagnostics);
    if (!databaseConfigured) console.warn("Supabase client is not ready; feedback endpoints will return HTTP 503.");
  });
}

module.exports = app;
