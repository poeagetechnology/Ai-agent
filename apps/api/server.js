const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

const crypto = require("node:crypto");
const express = require("express");
const { PrismaClient } = require("@prisma/client");
const { isIndianPhone, toIndianE164, normalizeOptionalText } = require("./lib/validation");

const app = express();
const prisma = new PrismaClient();
const port = Number(process.env.API_PORT || 3001);
const activeStatuses = ["QUEUED", "RINGING", "IN_PROGRESS"];
const finalStatuses = ["COMPLETED", "NO_ANSWER", "BUSY", "FAILED"];
// A call with no update for this long lost its final event and must not block new calls.
const STALE_CALL_MS = 2 * 60 * 60 * 1000;
let outboundCallPending = false;

app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") {
    return false;
  }
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function requireToken(expectedToken, headerName, missingMessage) {
  return (req, res, next) => {
    if (!expectedToken || expectedToken.length < 32 || expectedToken.startsWith("replace-")) {
      return res.status(503).json({ error: missingMessage });
    }
    if (!safeEqual(req.get(headerName), `Bearer ${expectedToken}`)) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    return next();
  };
}

function hasConfiguredSecret(value) {
  return typeof value === "string" && value.length >= 32 && !value.startsWith("replace-");
}

const requireAdmin = requireToken(
  process.env.ADMIN_TOKEN,
  "authorization",
  "Set ADMIN_TOKEN in the local .env file before using the console."
);
const requireService = requireToken(
  process.env.SERVICE_TOKEN,
  "authorization",
  "Internal service authentication is not configured."
);

function assertText(value, label, maxLength = 500) {
  try {
    return normalizeOptionalText(value, maxLength);
  } catch (error) {
    throw Object.assign(new Error(`${label}: ${error.message}`), { status: 400 });
  }
}

function normalizeProviderStatus(status) {
  const value = String(status || "").toLowerCase();
  if (value === "queued" || value === "initiated") return "QUEUED";
  if (value === "ringing") return "RINGING";
  if (value === "in-progress" || value === "answered") return "IN_PROGRESS";
  if (value === "completed") return "COMPLETED";
  if (value === "no-answer") return "NO_ANSWER";
  if (value === "busy") return "BUSY";
  if (value === "failed") return "FAILED";
  return null;
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/setup-status", (_req, res) => {
  res.json({
    adminConfigured: hasConfiguredSecret(process.env.ADMIN_TOKEN),
    aiConfigured: Boolean(process.env.OPENAI_API_KEY),
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    exotelConfigured: Boolean(
      process.env.EXOTEL_API_KEY &&
      process.env.EXOTEL_API_TOKEN &&
      process.env.EXOTEL_ACCOUNT_SID &&
      process.env.EXOTEL_CALLER_ID &&
      process.env.EXOTEL_FLOW_URL &&
      process.env.API_PUBLIC_URL &&
      hasConfiguredSecret(process.env.EXOTEL_STATUS_TOKEN)
    ),
    streamAuthConfigured: Boolean(process.env.EXOTEL_STREAM_USERNAME && process.env.EXOTEL_STREAM_PASSWORD),
    handoffEnabled: process.env.HUMAN_HANDOFF_ENABLED === "true",
    outboundCallsEnabled: process.env.OUTBOUND_CALLS_ENABLED === "true"
  });
});

app.get("/api/leads", requireAdmin, async (_req, res, next) => {
  try {
    const leads = await prisma.lead.findMany({
      orderBy: { updatedAt: "desc" },
      include: { calls: { orderBy: { createdAt: "desc" }, take: 5 } }
    });
    res.json({ leads });
  } catch (error) {
    next(error);
  }
});

app.post("/api/leads", requireAdmin, async (req, res, next) => {
  try {
    const { phone, consent, name, company, need, timeline, callbackPreference } = req.body || {};
    const nameValue = assertText(name, "Name", 120);
    const needValue = assertText(need, "Need");
    if (!isIndianPhone(phone)) {
      return res.status(400).json({ error: "Enter an Indian mobile number in +91 E.164 format." });
    }
    if (!nameValue || !needValue) {
      return res.status(400).json({ error: "Name and need are required." });
    }
    if (consent !== true) {
      return res.status(400).json({ error: "Explicit consent is required before adding an outbound lead." });
    }

    const optionalData = {};
    for (const [field, value, maxLength] of [
      ["company", company, 160],
      ["timeline", timeline, 160],
      ["callbackPreference", callbackPreference, 160]
    ]) {
      if (value !== undefined) optionalData[field] = assertText(value, field, maxLength);
    }
    const lead = await prisma.lead.upsert({
      where: { phone },
      create: {
        phone,
        name: nameValue,
        need: needValue,
        ...optionalData,
        consentAt: new Date(),
        consentSource: "operator-confirmed"
      },
      update: {
        name: nameValue,
        need: needValue,
        ...optionalData,
        consentAt: new Date(),
        consentSource: "operator-confirmed",
        optedOutAt: null
      }
    });
    res.status(201).json({ lead });
  } catch (error) {
    next(error);
  }
});

app.post("/api/leads/:id/opt-out", requireAdmin, async (req, res, next) => {
  try {
    const lead = await prisma.lead.update({
      where: { id: req.params.id },
      data: { optedOutAt: new Date() }
    });
    res.json({ lead });
  } catch (error) {
    next(error);
  }
});

app.post("/api/leads/:id/call", requireAdmin, async (req, res, next) => {
  let call;
  try {
    if (req.body?.confirm !== true) {
      return res.status(400).json({ error: "Confirm the individual call before dialing." });
    }
    if (outboundCallPending) {
      return res.status(409).json({ error: "Another outbound call request is being submitted." });
    }
    outboundCallPending = true;
    if (process.env.OUTBOUND_CALLS_ENABLED !== "true") {
      return res.status(403).json({ error: "Outbound calling is disabled. Enable it explicitly in .env." });
    }
    if (!process.env.EXOTEL_API_KEY || !process.env.EXOTEL_API_TOKEN ||
        !process.env.EXOTEL_ACCOUNT_SID || !process.env.EXOTEL_CALLER_ID ||
        !process.env.EXOTEL_FLOW_URL) {
      return res.status(503).json({ error: "Exotel calling is not fully configured." });
    }
    if (!process.env.API_PUBLIC_URL || !hasConfiguredSecret(process.env.EXOTEL_STATUS_TOKEN)) {
      return res.status(503).json({ error: "Configure API_PUBLIC_URL and EXOTEL_STATUS_TOKEN for call callbacks." });
    }

    const lead = await prisma.lead.findUnique({ where: { id: req.params.id } });
    if (!lead) {
      return res.status(404).json({ error: "Lead not found." });
    }
    if (!isIndianPhone(lead.phone)) {
      return res.status(400).json({ error: "Lead phone number is not a valid Indian mobile number." });
    }
    if (!lead.consentAt || lead.optedOutAt) {
      return res.status(403).json({ error: "This lead does not have current outbound consent." });
    }
    await prisma.call.updateMany({
      where: { status: { in: activeStatuses }, updatedAt: { lt: new Date(Date.now() - STALE_CALL_MS) } },
      data: { status: "FAILED", errorMessage: "No final call status was received.", endedAt: new Date() }
    });
    const activeCount = await prisma.call.count({ where: { status: { in: activeStatuses } } });
    if (activeCount > 0) {
      return res.status(409).json({ error: "Another call is still active. Wait for it to finish first." });
    }
    const todayCount = await prisma.call.count({
      where: {
        direction: "OUTBOUND",
        createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) }
      }
    });
    const dailyLimit = Number(process.env.OUTBOUND_DAILY_LIMIT || 20);
    if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 100) {
      return res.status(503).json({ error: "OUTBOUND_DAILY_LIMIT must be an integer from 1 to 100." });
    }
    if (todayCount >= dailyLimit) {
      return res.status(429).json({ error: "The configured daily manual-call limit has been reached." });
    }

    call = await prisma.call.create({
      data: { leadId: lead.id, direction: "OUTBOUND", status: "QUEUED" }
    });

    const callback = new URL("/api/exotel/status", process.env.API_PUBLIC_URL);
    callback.searchParams.set("token", process.env.EXOTEL_STATUS_TOKEN);
    const form = new URLSearchParams({
      From: lead.phone,
      CallerId: process.env.EXOTEL_CALLER_ID,
      Url: process.env.EXOTEL_FLOW_URL,
      StatusCallback: callback.toString(),
      StatusCallbackContentType: "application/json"
    });
    form.append("StatusCallbackEvents[]", "terminal");

    const baseUrl = process.env.EXOTEL_API_BASE_URL || "https://api.in.exotel.com";
    const endpoint = `${baseUrl.replace(/\/$/, "")}/v1/Accounts/${encodeURIComponent(process.env.EXOTEL_ACCOUNT_SID)}/Calls/connect`;
    const credentials = Buffer.from(`${process.env.EXOTEL_API_KEY}:${process.env.EXOTEL_API_TOKEN}`).toString("base64");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: form
    });
    const responseText = await response.text();
    if (!response.ok) {
      await prisma.call.update({
        where: { id: call.id },
        data: { status: "FAILED", errorMessage: `Exotel returned HTTP ${response.status}`, endedAt: new Date() }
      });
      return res.status(502).json({ error: `Exotel rejected the call request (HTTP ${response.status}).` });
    }

    let providerSid;
    try {
      const payload = JSON.parse(responseText);
      providerSid = payload.Call?.Sid || payload.call?.sid || payload.Sid;
    } catch {
      providerSid = responseText.match(/<(?:Sid|CallSid)>([^<]+)<\/(?:Sid|CallSid)>/i)?.[1];
    }
    if (!providerSid) {
      await prisma.call.update({
        where: { id: call.id },
        data: { status: "FAILED", errorMessage: "Exotel response did not contain a call identifier.", endedAt: new Date() }
      });
      return res.status(502).json({ error: "Exotel accepted no identifiable call. Check provider response format." });
    }

    const updatedCall = await prisma.call.update({
      where: { id: call.id },
      data: { providerSid }
    });
    return res.status(202).json({ call: updatedCall });
  } catch (error) {
    if (call) {
      await prisma.call.update({
        where: { id: call.id },
        data: { status: "FAILED", errorMessage: "Call request failed before provider confirmation.", endedAt: new Date() }
      }).catch((updateError) => console.error("Could not mark call failed:", updateError.code || updateError.name));
    }
    return next(error);
  } finally {
    outboundCallPending = false;
  }
});

app.post("/api/exotel/status", async (req, res, next) => {
  const expected = process.env.EXOTEL_STATUS_TOKEN;
  if (!hasConfiguredSecret(expected) || !safeEqual(req.query.token, expected)) {
    return res.status(401).json({ error: "Unauthorized callback." });
  }
  try {
    const sid = req.body?.CallSid || req.body?.call_sid || req.body?.Sid;
    const status = normalizeProviderStatus(req.body?.Status || req.body?.status);
    if (typeof sid !== "string" || !status) {
      return res.status(400).json({ error: "Callback is missing a recognized call ID or status." });
    }
    const data = { status };
    if (finalStatuses.includes(status)) {
      data.endedAt = new Date();
    }
    const call = await prisma.call.findUnique({ where: { providerSid: sid } });
    if (!call) {
      return res.status(404).json({ error: "Record not found." });
    }
    // A late progress event must not reopen a finished call.
    if (finalStatuses.includes(status) || !finalStatuses.includes(call.status)) {
      await prisma.call.update({ where: { id: call.id }, data });
    }
    return res.sendStatus(204);
  } catch (error) {
    return next(error);
  }
});

app.post("/internal/calls/start", requireService, async (req, res, next) => {
  try {
    const { providerSid, from, direction } = req.body || {};
    if (typeof providerSid !== "string") {
      return res.status(400).json({ error: "Invalid call start metadata." });
    }
    const existingCall = await prisma.call.findUnique({ where: { providerSid } });
    if (existingCall) {
      const call = await prisma.call.update({
        where: { id: existingCall.id },
        data: { status: "IN_PROGRESS", startedAt: new Date() },
        include: { lead: true }
      });
      return res.json({
        callId: call.id,
        leadId: call.leadId,
        lead: call.lead,
        direction: call.direction
      });
    }
    if (direction !== "inbound") {
      return res.status(404).json({ error: "Outbound call record is not ready for this provider call." });
    }

    const phone = toIndianE164(from);
    const lead = phone
      ? await prisma.lead.upsert({
          where: { phone },
          create: { phone },
          update: {}
        })
      : null;
    const call = await prisma.call.create({
      data: {
        providerSid,
        direction: "INBOUND",
        status: "IN_PROGRESS",
        startedAt: new Date(),
        leadId: lead?.id
      }
    });
    return res.json({
      callId: call.id,
      leadId: lead?.id || null,
      lead,
      direction: call.direction
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/internal/calls/:id/lead", requireService, async (req, res, next) => {
  try {
    const call = await prisma.call.findUnique({ where: { id: req.params.id } });
    if (!call?.leadId) {
      return res.status(409).json({ error: "Call has no associated lead." });
    }
    const { name, company, need, timeline, callbackPreference, callbackConsent } = req.body || {};
    const update = {};
    for (const [field, value, maxLength] of [
      ["name", name, 120],
      ["company", company, 160],
      ["need", need, 500],
      ["timeline", timeline, 160],
      ["callbackPreference", callbackPreference, 160]
    ]) {
      // The agent sends null for details it has not learned; keep what is already saved.
      const text = assertText(value, field, maxLength);
      if (text !== null) update[field] = text;
    }
    if (callbackConsent === true) {
      update.consentAt = new Date();
      update.consentSource = "caller-confirmed";
      update.optedOutAt = null;
    }
    const lead = await prisma.lead.update({ where: { id: call.leadId }, data: update });
    return res.json({ lead });
  } catch (error) {
    return next(error);
  }
});

app.post("/internal/calls/:id/opt-out", requireService, async (req, res, next) => {
  try {
    const call = await prisma.call.findUnique({ where: { id: req.params.id } });
    if (!call?.leadId) {
      return res.status(409).json({ error: "Call has no associated lead." });
    }
    const lead = await prisma.lead.update({
      where: { id: call.leadId },
      data: { optedOutAt: new Date() }
    });
    return res.json({ lead });
  } catch (error) {
    return next(error);
  }
});

app.post("/internal/calls/:id/handoff", requireService, async (req, res, next) => {
  try {
    const call = await prisma.call.update({
      where: { id: req.params.id },
      data: { status: "HANDOFF_REQUESTED" }
    });
    return res.json({ call });
  } catch (error) {
    return next(error);
  }
});

app.post("/internal/calls/:id/finish", requireService, async (req, res, next) => {
  try {
    const status = req.body?.status;
    if (!["COMPLETED", "FAILED"].includes(status)) {
      return res.status(400).json({ error: "Invalid final call status." });
    }
    const call = await prisma.call.update({
      where: { id: req.params.id },
      data: { status, endedAt: new Date() }
    });
    return res.json({ call });
  } catch (error) {
    return next(error);
  }
});

// In production the API also serves the built web console from the same origin.
if (process.env.WEB_BUILD_DIR) {
  app.use(express.static(path.resolve(process.env.WEB_BUILD_DIR)));
}

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error.status) {
    return res.status(error.status).json({ error: error.message });
  }
  if (error.code === "P2025") {
    return res.status(404).json({ error: "Record not found." });
  }
  if (error.code === "P2002") {
    return res.status(409).json({ error: "A lead with this phone number already exists." });
  }
  console.error("API request failed:", error.code || error.name || "unknown error");
  return res.status(500).json({ error: "The request could not be completed." });
});

if (require.main === module) {
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`API listening on port ${port}`);
  });
  const shutdown = async () => {
    server.close();
    await prisma.$disconnect();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = { app, prisma, normalizeProviderStatus };
