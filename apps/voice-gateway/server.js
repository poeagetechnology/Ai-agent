const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

const crypto = require("node:crypto");
const http = require("node:http");
const WebSocket = require("ws");
const { buildAgentInstructions } = require("./lib/agent-instructions");
const { EXOTEL_RATE, createExotelAudioSender } = require("./lib/audio");

const port = Number(process.env.VOICE_GATEWAY_PORT || 3002);
const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }
  res.writeHead(404);
  res.end();
});
const exotelServer = new WebSocket.WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

function basicAuthMatches(header) {
  const username = process.env.EXOTEL_STREAM_USERNAME;
  const password = process.env.EXOTEL_STREAM_PASSWORD;
  if (!username || !password || typeof header !== "string" || !header.startsWith("Basic ")) {
    return false;
  }
  const supplied = Buffer.from(header.slice(6), "base64").toString("utf8");
  const expected = `${username}:${password}`;
  const suppliedBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  return suppliedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(suppliedBuffer, expectedBuffer);
}

server.on("upgrade", (req, socket, head) => {
  const requestUrl = new URL(req.url, "http://localhost");
  if (requestUrl.pathname !== "/media") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }
  if (!basicAuthMatches(req.headers.authorization)) {
    const status = process.env.EXOTEL_STREAM_USERNAME && process.env.EXOTEL_STREAM_PASSWORD
      ? "401 Unauthorized"
      : "503 Service Unavailable";
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
    return;
  }
  exotelServer.handleUpgrade(req, socket, head, (ws) => {
    exotelServer.emit("connection", ws, req, requestUrl);
  });
});

async function internalRequest(route, body) {
  if (!process.env.SERVICE_TOKEN) {
    throw new Error("SERVICE_TOKEN is not configured.");
  }
  const baseUrl = process.env.API_INTERNAL_URL || `http://127.0.0.1:${process.env.API_PORT || 3001}`;
  const response = await fetch(new URL(route, baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.SERVICE_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000)
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Internal API returned HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  return text ? JSON.parse(text) : {};
}

function makeToolDefinitions(handoffEnabled) {
  const tools = [
    {
      type: "function",
      name: "capture_lead",
      description: "Save lead details the caller explicitly provided.",
      parameters: {
        type: "object",
        properties: {
          name: { type: ["string", "null"], description: "Caller name." },
          company: { type: ["string", "null"], description: "Company name." },
          need: { type: ["string", "null"], description: "What the caller needs." },
          timeline: { type: ["string", "null"], description: "The caller's timeline." },
          callbackPreference: { type: ["string", "null"], description: "Whether and when the caller prefers a callback." },
          callbackConsent: { type: "boolean", description: "True only if the caller explicitly agreed to a future callback." }
        },
        required: ["name", "company", "need", "timeline", "callbackPreference", "callbackConsent"],
        additionalProperties: false
      }
    },
    {
      type: "function",
      name: "record_opt_out",
      description: "Record a clear request from the caller not to receive future calls.",
      parameters: { type: "object", properties: {}, required: [], additionalProperties: false }
    }
  ];
  if (handoffEnabled) {
    tools.push({
      type: "function",
      name: "request_human_handoff",
      description: "Request transfer to the human queue when the caller asks for a person or the issue needs human judgment.",
      parameters: {
        type: "object",
        properties: { reason: { type: "string", maxLength: 240 } },
        required: ["reason"],
        additionalProperties: false
      }
    });
  }
  return tools;
}

function sendJson(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function startSession(exotel, requestUrl) {
  const state = {
    streamSid: null,
    callId: null,
    leadId: null,
    direction: "INBOUND",
    realtimeReady: false,
    pendingAudio: [],
    handoffRequested: false,
    finishing: false,
    markTimer: null
  };
  const audioSender = createExotelAudioSender((message) => {
    message.stream_sid = state.streamSid;
    sendJson(exotel, message);
  });

  const model = process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1";
  const realtime = new WebSocket(
    `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "OpenAI-Safety-Identifier": crypto.createHash("sha256")
          .update(`${state.streamSid || "pending"}:${Date.now()}`)
          .digest("hex")
      },
      handshakeTimeout: 10000,
      maxPayload: 2 * 1024 * 1024
    }
  );
  let sessionConfigured = false;

  async function finish(status) {
    if (state.finishing || !state.callId) return;
    state.finishing = true;
    clearTimeout(state.markTimer);
    if (state.handoffRequested) return;
    try {
      await internalRequest(`/internal/calls/${encodeURIComponent(state.callId)}/finish`, { status });
    } catch (error) {
      console.error("Could not save final call status:", error.message);
    }
  }

  async function onCallStart(event) {
    state.streamSid = event.start?.stream_sid || event.stream_sid;
    const callSid = event.start?.call_sid;
    const from = event.start?.from;
    state.direction = String(event.start?.direction || requestUrl.searchParams.get("direction") || "inbound").toUpperCase();
    if (!callSid || !state.streamSid || !["INBOUND", "OUTBOUND"].includes(state.direction)) {
      throw new Error("Exotel start event is missing valid call metadata.");
    }
    const sampleRate = Number(event.start?.media_format?.sample_rate || EXOTEL_RATE);
    if (sampleRate !== EXOTEL_RATE) {
      throw new Error(`Exotel stream is ${sampleRate} Hz; configure its Voicebot applet for ${EXOTEL_RATE} Hz.`);
    }
    const call = await internalRequest("/internal/calls/start", {
      providerSid: callSid,
      from,
      direction: state.direction.toLowerCase()
    });
    state.callId = call.callId;
    state.leadId = call.leadId;
    state.direction = call.direction;
    if (!state.leadId) {
      console.warn("Call started without a valid lead phone; qualification will not be persisted.");
    }
    configureSession();
  }

  function configureSession() {
    if (sessionConfigured || !state.callId || realtime.readyState !== WebSocket.OPEN) return;
    sessionConfigured = true;
    sendJson(realtime, {
      type: "session.update",
      session: {
        type: "realtime",
        model,
        output_modalities: ["audio"],
        instructions: buildAgentInstructions(state.direction, process.env.HUMAN_HANDOFF_ENABLED === "true"),
        audio: {
          input: {
            format: { type: "audio/pcm", rate: EXOTEL_RATE },
            turn_detection: { type: "semantic_vad" }
          },
          output: {
            format: { type: "audio/pcm", rate: EXOTEL_RATE },
            voice: process.env.OPENAI_REALTIME_VOICE || "marin"
          }
        },
        tools: makeToolDefinitions(process.env.HUMAN_HANDOFF_ENABLED === "true"),
        tool_choice: "auto"
      }
    });
  }

  async function executeTool(event) {
    const callId = event.call_id;
    const name = event.name;
    let args;
    try {
      args = JSON.parse(event.arguments || "{}");
    } catch {
      throw new Error(`OpenAI returned malformed arguments for ${name}.`);
    }

    if (!state.callId) {
      throw new Error("Call context is not ready for tool execution.");
    }

    if (name === "capture_lead") {
      if (!state.leadId) {
        return { error: "No eligible lead record is available for this call." };
      }
      await internalRequest(`/internal/calls/${encodeURIComponent(state.callId)}/lead`, {
        name: args.name,
        company: args.company,
        need: args.need,
        timeline: args.timeline,
        callbackPreference: args.callbackPreference,
        callbackConsent: args.callbackConsent === true
      });
      return { saved: true };
    }
    if (name === "record_opt_out") {
      if (!state.leadId) {
        return { saved: false, error: "No lead record is available." };
      }
      await internalRequest(`/internal/calls/${encodeURIComponent(state.callId)}/opt-out`, {});
      return { saved: true };
    }
    if (name === "request_human_handoff" && process.env.HUMAN_HANDOFF_ENABLED === "true") {
      await internalRequest(`/internal/calls/${encodeURIComponent(state.callId)}/handoff`, {
        reason: typeof args.reason === "string" ? args.reason.slice(0, 240) : ""
      });
      state.handoffRequested = true;
      return { ready: true, instruction: "Tell the caller you are connecting them now." };
    }
    return { error: `Unsupported agent tool: ${name}` };
  }

  realtime.on("open", configureSession);

  realtime.on("message", async (raw) => {
    let event;
    try {
      event = JSON.parse(raw.toString());
    } catch {
      console.error("Received malformed event from OpenAI.");
      return;
    }
    if (event.type === "session.updated") {
      state.realtimeReady = true;
      for (const payload of state.pendingAudio.splice(0)) {
        sendJson(realtime, payload);
      }
      sendJson(realtime, { type: "response.create" });
      return;
    }
    if (event.type === "error") {
      console.error("OpenAI Realtime error:", event.error?.message || "unknown provider error");
      if (exotel.readyState === WebSocket.OPEN) exotel.close(1011, "voice service error");
      return;
    }
    if (event.type === "input_audio_buffer.speech_started") {
      audioSender.reset();
      sendJson(exotel, { event: "clear", stream_sid: state.streamSid });
      sendJson(realtime, { type: "response.cancel" });
      return;
    }
    if (event.type === "response.output_audio.delta" && typeof event.delta === "string") {
      try {
        audioSender.append(event.delta);
      } catch (error) {
        console.error("Invalid audio delta:", error.message);
      }
      return;
    }
    if (event.type === "response.output_audio.done") {
      audioSender.flush();
      return;
    }
    if (event.type === "response.function_call_arguments.done") {
      let output;
      try {
        output = await executeTool(event);
      } catch (error) {
        console.error("Agent tool failed:", error.message);
        output = { error: "The requested action could not be completed." };
      }
      sendJson(realtime, {
        type: "conversation.item.create",
        item: {
          type: "function_call_output",
          call_id: event.call_id,
          output: JSON.stringify(output)
        }
      });
      sendJson(realtime, { type: "response.create" });
      return;
    }
    if (event.type === "response.done" && state.handoffRequested) {
      audioSender.flush();
      sendJson(exotel, {
        event: "mark",
        stream_sid: state.streamSid,
        mark: { name: "handoff-ready" }
      });
      state.markTimer = setTimeout(() => {
        if (exotel.readyState === WebSocket.OPEN) exotel.close(1000, "handoff");
      }, 5000);
    }
  });

  realtime.on("error", (error) => {
    console.error("OpenAI Realtime connection failed:", error.message);
    if (exotel.readyState === WebSocket.OPEN) exotel.close(1011, "voice service unavailable");
  });

  realtime.on("close", () => {
    state.realtimeReady = false;
  });

  exotel.on("message", async (raw) => {
    let event;
    try {
      event = JSON.parse(raw.toString());
    } catch {
      console.error("Received malformed event from Exotel.");
      exotel.close(1007, "invalid event");
      return;
    }
    try {
      if (event.event === "start") {
        await onCallStart(event);
        return;
      }
      if (event.event === "media" && typeof event.media?.payload === "string") {
        const payload = { type: "input_audio_buffer.append", audio: event.media.payload };
        if (state.realtimeReady) {
          sendJson(realtime, payload);
        } else if (state.pendingAudio.length < 50) {
          state.pendingAudio.push(payload);
        } else {
          console.error("Voice model startup exceeded the audio buffer limit.");
          exotel.close(1013, "voice model startup timeout");
        }
        return;
      }
      if (event.event === "dtmf" && typeof event.dtmf?.digit === "string") {
        sendJson(realtime, {
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: `Caller pressed ${event.dtmf.digit}.` }]
          }
        });
        sendJson(realtime, { type: "response.create" });
        return;
      }
      if (event.event === "mark" && event.mark?.name === "handoff-ready" && state.handoffRequested) {
        clearTimeout(state.markTimer);
        exotel.close(1000, "handoff");
        return;
      }
      if (event.event === "stop") {
        await finish("COMPLETED");
        if (realtime.readyState === WebSocket.OPEN) realtime.close(1000, "call ended");
      }
    } catch (error) {
      console.error("Exotel call event failed:", error.message);
      if (exotel.readyState === WebSocket.OPEN) exotel.close(1011, "call processing failed");
    }
  });

  exotel.on("close", async () => {
    clearTimeout(state.markTimer);
    if (realtime.readyState === WebSocket.OPEN) realtime.close(1000, "Exotel stream closed");
    await finish("COMPLETED");
  });

  exotel.on("error", (error) => {
    console.error("Exotel WebSocket error:", error.message);
  });
}

exotelServer.on("connection", (exotel, _req, requestUrl) => {
  if (!process.env.OPENAI_API_KEY) {
    console.error("Incoming Exotel stream rejected: OPENAI_API_KEY is not configured.");
    exotel.close(1011, "voice model unavailable");
    return;
  }
  startSession(exotel, requestUrl);
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Voice gateway listening on port ${port}`);
});

async function shutdown() {
  exotelServer.close();
  server.close();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
