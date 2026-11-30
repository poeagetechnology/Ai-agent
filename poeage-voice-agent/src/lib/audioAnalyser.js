/**
 * Creates an AnalyserNode for a MediaStream. Must be created from a user gesture
 * (the "start" click) so the AudioContext is allowed to run.
 */
export function createStreamAnalyser(stream, { fftSize = 128, smoothing = 0.82 } = {}) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass || !stream) return null;

  const context = new AudioContextClass();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = fftSize;
  analyser.smoothingTimeConstant = smoothing;
  source.connect(analyser);
  context.resume?.().catch(() => {});

  return {
    analyser,
    dispose() {
      try {
        source.disconnect();
      } catch {
        /* already disconnected */
      }
      context.close().catch(() => {});
    },
  };
}

/** Average level 0..1 of the current frame. */
export function readLevel(analyser, buffer) {
  if (!analyser) return 0;
  analyser.getByteFrequencyData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 1) sum += buffer[i];
  return Math.min(1, sum / buffer.length / 160);
}
