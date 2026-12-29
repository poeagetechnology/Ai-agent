// Runs the real API and voice gateway against PostgreSQL, with local stand-ins for
// Exotel and OpenAI. Needs TEST_DATABASE_URL: its lead and call tables are emptied.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createRequire } = require("node:module");
// Use the gateway's own ws version; the one at the root belongs to the web build tools.
const { WebSocket, WebSocketServer } = createRequire(require.resolve("../../apps/voice-gateway/server"))("ws");

const databaseUrl = process.env.TEST_DATABASE_URL;
const ADMIN = "a".repeat(40);
const SERVICE = "s".repeat(40);
const STATUS = "t".repeat(40);
const PHONE = "+919876543210";

const listen = (server) => new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});

async function waitFor(check, label) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("phone agent", { skip: databaseUrl ? false : "set TEST_DATABASE_URL to run" }, async (t) => {
  // Stand-in for Exotel's call API.
  const dialled = [];
  let dialStatus = 200;
  const exotelApi = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      dialled.push({ url: req.url, form: new URLSearchParams(body) });
      res.writeHead(dialStatus, { "content-type": "application/json" });
      res.end(JSON.stringify({ Call: { Sid: `out-${dialled.length}` } }));
    });
  });
  // Stand-in for OpenAI Realtime.
  const modelServer = http.createServer();
  const modelSockets = new WebSocketServer({ server: modelServer });
  const models = [];
  modelSockets.on("connection", (socket) => {
    const model = { socket, received: [], send: (event) => socket.send(JSON.stringify(event)) };
    model.count = (type) => model.received.filter((event) => event.type === type).length;
    socket.on("message", (raw) => {
      const event = JSON.parse(raw);
      model.received.push(event);
      if (event.type === "session.update") model.send({ type: "session.updated" });
    });
    models.push(model);
  });

  const exotelPort = await listen(exotelApi);
  const modelPort = await listen(modelServer);
  Object.assign(process.env, {
    DATABASE_URL: databaseUrl,
    ADMIN_TOKEN: ADMIN,
    SERVICE_TOKEN: SERVICE,
    EXOTEL_STATUS_TOKEN: STATUS,
    EXOTEL_API_KEY: "key",
    EXOTEL_API_TOKEN: "token",
    EXOTEL_ACCOUNT_SID: "account",
    EXOTEL_CALLER_ID: "08000000000",
    EXOTEL_FLOW_URL: "http://my.exotel.com/account/exoml/start_voice/1",
    EXOTEL_API_BASE_URL: `http://127.0.0.1:${exotelPort}`,
    EXOTEL_STREAM_USERNAME: "stream",
    EXOTEL_STREAM_PASSWORD: "secret",
    API_PUBLIC_URL: "https://example.test",
    OPENAI_API_KEY: "test-key",
    OPENAI_REALTIME_URL: `ws://127.0.0.1:${modelPort}`,
    OUTBOUND_CALLS_ENABLED: "true",
    OUTBOUND_DAILY_LIMIT: "20",
    HUMAN_HANDOFF_ENABLED: "true"
  });
  const { app, prisma } = require("../../apps/api/server");
  const gateway = require("../../apps/voice-gateway/server");
  const apiServer = http.createServer(app);
  const apiPort = await listen(apiServer);
  process.env.API_INTERNAL_URL = `http://127.0.0.1:${apiPort}`;
  const gatewayPort = await listen(gateway.server);

  t.after(async () => {
    gateway.shutdown();
    for (const client of modelSockets.clients) client.terminate();
    for (const server of [apiServer, exotelApi, modelServer]) {
      server.close();
      server.closeAllConnections();
    }
    await prisma.$disconnect();
  });
  t.beforeEach(async () => {
    await prisma.call.deleteMany();
    await prisma.lead.deleteMany();
    dialStatus = 200;
  });

  async function api(route, { method = "POST", token = ADMIN, body } = {}) {
    const response = await fetch(`http://127.0.0.1:${apiPort}${route}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body && JSON.stringify(body)
    });
    const text = await response.text();
    return { status: response.status, body: text.startsWith("{") ? JSON.parse(text) : {} };
  }
  const addLead = async () => (await api("/api/leads", {
    body: { phone: PHONE, name: "Asha", need: "Website", consent: true }
  })).body.lead;
  const statusCallback = (sid, status) =>
    api(`/api/exotel/status?token=${STATUS}`, { body: { CallSid: sid, Status: status } });

  function connect(auth = "stream:secret") {
    return new WebSocket(`ws://127.0.0.1:${gatewayPort}/media?direction=inbound`, {
      headers: { authorization: `Basic ${Buffer.from(auth).toString("base64")}` }
    });
  }
  // Starts a call and waits for the agent to be asked for its greeting.
  async function startCall(sid, from = PHONE) {
    const index = models.length;
    const socket = connect();
    const phone = { socket, received: [], closed: null, send: (event) => socket.send(JSON.stringify(event)) };
    socket.on("message", (raw) => phone.received.push(JSON.parse(raw)));
    socket.on("close", (code) => { phone.closed = code; });
    await new Promise((resolve, reject) => { socket.on("open", resolve); socket.on("error", reject); });
    phone.send({
      event: "start",
      stream_sid: "stream-1",
      start: { stream_sid: "stream-1", call_sid: sid, from, media_format: { sample_rate: "24000" } }
    });
    const model = await waitFor(() => models[index], "model connection");
    await waitFor(() => model.count("response.create") === 1, "greeting request");
    return { phone, model };
  }
  const callTool = (model, name, args) => {
    model.send({ type: "response.created" });
    model.send({
      type: "response.done",
      response: {
        status: "completed",
        output: [{ type: "function_call", status: "completed", name, call_id: `tool-${name}`, arguments: JSON.stringify(args) }]
      }
    });
  };
  const lead = () => prisma.lead.findUnique({ where: { phone: PHONE } });
  const callRecord = (sid) => prisma.call.findUnique({ where: { providerSid: sid } });

  await t.test("rejects wrong credentials", async () => {
    assert.equal((await api("/api/leads", { method: "GET", token: "wrong" })).status, 401);
    assert.equal((await api("/internal/calls/start", { token: ADMIN, body: {} })).status, 401);
    const socket = connect("stream:wrong");
    const message = await new Promise((resolve) => socket.on("error", (error) => resolve(error.message)));
    assert.match(message, /401/);
  });

  await t.test("saves lead details without erasing earlier ones", async () => {
    // Exotel can send Indian numbers with a leading zero.
    const { phone, model } = await startCall("in-1", "09876543210");
    const blank = { name: null, company: null, need: null, timeline: null, callbackPreference: null, callbackConsent: false };
    callTool(model, "capture_lead", { ...blank, name: "Ravi", need: "Mobile app" });
    await waitFor(() => model.count("response.create") === 2, "follow-up response");
    callTool(model, "capture_lead", { ...blank, timeline: "Next month" });
    await waitFor(() => model.count("response.create") === 3, "second follow-up response");
    const saved = await lead();
    assert.equal(saved.name, "Ravi");
    assert.equal(saved.need, "Mobile app");
    assert.equal(saved.timeline, "Next month");
    assert.equal(saved.consentAt, null);
    phone.send({ event: "stop", stream_sid: "stream-1" });
    await waitFor(async () => (await callRecord("in-1")).status === "COMPLETED", "completed call");
    phone.socket.close();
  });

  await t.test("stays on the line when the caller interrupts", async () => {
    const { phone, model } = await startCall("in-2");
    model.send({ type: "response.created" });
    model.send({
      type: "response.output_audio.delta", item_id: "item-1", content_index: 0,
      delta: Buffer.alloc(480000).toString("base64")
    });
    await waitFor(() => phone.received.some((event) => event.event === "media"), "agent audio");
    model.send({ type: "input_audio_buffer.speech_started" });
    await waitFor(() => phone.received.some((event) => event.event === "clear"), "cleared audio");
    const truncate = await waitFor(
      () => model.received.find((event) => event.type === "conversation.item.truncate"), "truncate");
    assert.equal(truncate.item_id, "item-1");
    assert.ok(truncate.audio_end_ms < 10000);
    assert.equal(model.count("response.cancel"), 0);
    model.send({ type: "error", error: { message: "one event was invalid" } });
    phone.send({ event: "media", media: { payload: "AAAA" } });
    await waitFor(() => model.count("input_audio_buffer.append") === 1, "caller audio after the error");
    assert.equal(phone.closed, null);
    phone.socket.close();
    await waitFor(async () => (await callRecord("in-2")).status === "COMPLETED", "completed call");
  });

  await t.test("hangs up and records a failure when the model disconnects", async () => {
    const { phone, model } = await startCall("in-3");
    model.socket.close();
    await waitFor(() => phone.closed === 1011, "phone stream closed");
    await waitFor(async () => (await callRecord("in-3")).status === "FAILED", "failed call");
  });

  await t.test("hands off after the caller has heard the transfer message", async () => {
    const { phone, model } = await startCall("in-4");
    callTool(model, "request_human_handoff", { reason: "asked for a person" });
    await waitFor(() => model.count("response.create") === 2, "transfer message");
    assert.equal(phone.received.some((event) => event.event === "mark"), false);
    model.send({ type: "response.created" });
    model.send({ type: "response.done", response: { status: "completed", output: [] } });
    await waitFor(() => phone.received.some((event) => event.event === "mark"), "handoff mark");
    phone.send({ event: "mark", mark: { name: "handoff-ready" } });
    await waitFor(() => phone.closed === 1000, "stream released to the human queue");
    assert.equal((await callRecord("in-4")).status, "HANDOFF_REQUESTED");
  });

  await t.test("an opt-out during a call blocks later calls", async () => {
    const { id } = await addLead();
    const { phone, model } = await startCall("in-5");
    callTool(model, "record_opt_out", {});
    await waitFor(() => model.count("response.create") === 2, "opt-out confirmation");
    phone.socket.close();
    await waitFor(async () => (await callRecord("in-5")).status === "COMPLETED", "completed call");
    assert.equal((await api(`/api/leads/${id}/call`, { body: { confirm: true } })).status, 403);
  });

  await t.test("dials one consented lead at a time and follows its status", async () => {
    const { id } = await addLead();
    const dial = () => api(`/api/leads/${id}/call`, { body: { confirm: true } });
    assert.equal((await api(`/api/leads/${id}/call`, { body: {} })).status, 400);
    const placed = await dial();
    assert.equal(placed.status, 202);
    const { form } = dialled.at(-1);
    assert.equal(form.get("From"), PHONE);
    assert.equal(form.get("StatusCallbackContentType"), "application/json");
    assert.equal((await dial()).status, 409);

    const sid = placed.body.call.providerSid;
    assert.equal((await statusCallback(sid, "completed")).status, 204);
    assert.equal((await statusCallback(sid, "in-progress")).status, 204);
    assert.equal((await callRecord(sid)).status, "COMPLETED");
    assert.equal((await dial()).status, 202);
  });

  await t.test("a call that never reported its end stops blocking new calls", async () => {
    const { id } = await addLead();
    await prisma.call.create({
      data: { direction: "INBOUND", status: "IN_PROGRESS", updatedAt: new Date(Date.now() - 3 * 3600 * 1000) }
    });
    assert.equal((await api(`/api/leads/${id}/call`, { body: { confirm: true } })).status, 202);
  });

  await t.test("records a rejected dial as failed", async () => {
    const { id } = await addLead();
    dialStatus = 401;
    assert.equal((await api(`/api/leads/${id}/call`, { body: { confirm: true } })).status, 502);
    assert.equal((await prisma.call.findFirst({ where: { leadId: id } })).status, "FAILED");
  });
});
