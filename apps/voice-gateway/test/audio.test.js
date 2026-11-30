const test = require("node:test");
const assert = require("node:assert/strict");
const { EXOTEL_CHUNK_BYTES, createExotelAudioSender } = require("../lib/audio");
const { buildAgentInstructions } = require("../lib/agent-instructions");

test("audio sender emits aligned 24 kHz chunks and pads the final chunk", () => {
  const messages = [];
  const sender = createExotelAudioSender((message) => messages.push(message));
  sender.append(Buffer.alloc(EXOTEL_CHUNK_BYTES * 2 + 20).toString("base64"));
  assert.equal(messages.length, 2);
  sender.flush();
  assert.equal(messages.length, 3);
  for (const message of messages) {
    const bytes = Buffer.from(message.media.payload, "base64");
    assert.ok(bytes.length >= 3200);
    assert.equal(bytes.length % 320, 0);
    assert.equal(bytes.length % 2, 0);
  }
});

test("agent instructions never promise a transfer when it is disabled", () => {
  const instructions = buildAgentInstructions("OUTBOUND", false);
  assert.match(instructions, /English or Tamil/);
  assert.match(instructions, /human transfer is not configured/i);
  assert.match(instructions, /future callback/);
});
