const EXOTEL_RATE = 24000;
const EXOTEL_CHUNK_BYTES = 4800;
const EXOTEL_MIN_CHUNK_BYTES = 3200;
const EXOTEL_ALIGNMENT_BYTES = 320;

function createExotelAudioSender(send) {
  let pending = Buffer.alloc(0);

  function emit(bytes) {
    send({
      event: "media",
      media: { payload: bytes.toString("base64") }
    });
  }

  return {
    append(base64Audio) {
      const incoming = Buffer.from(base64Audio, "base64");
      if (incoming.length % 2 !== 0) {
        throw new Error("OpenAI audio delta was not aligned to 16-bit PCM samples.");
      }
      pending = Buffer.concat([pending, incoming]);
      while (pending.length >= EXOTEL_CHUNK_BYTES) {
        emit(pending.subarray(0, EXOTEL_CHUNK_BYTES));
        pending = pending.subarray(EXOTEL_CHUNK_BYTES);
      }
    },
    flush() {
      if (pending.length === 0) return;
      const targetLength = Math.max(
        EXOTEL_MIN_CHUNK_BYTES,
        Math.ceil(pending.length / EXOTEL_ALIGNMENT_BYTES) * EXOTEL_ALIGNMENT_BYTES
      );
      const finalChunk = Buffer.alloc(targetLength);
      pending.copy(finalChunk);
      emit(finalChunk);
      pending = Buffer.alloc(0);
    },
    reset() {
      pending = Buffer.alloc(0);
    }
  };
}

module.exports = {
  EXOTEL_RATE,
  EXOTEL_CHUNK_BYTES,
  createExotelAudioSender
};
