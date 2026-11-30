import { useEffect, useRef } from 'react';
import { readLevel } from '../../lib/audioAnalyser.js';

/** Live frequency bars drawn on a canvas. Idle state shows a gentle flat line. */
export function Waveform({ analyser, active, colors = ['#22d3ee', '#3b82f6'], height = 72, bars = 36, label }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const buffer = new Uint8Array(analyser?.frequencyBinCount || 64);
    let frame;
    let tick = 0;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      const { clientWidth, clientHeight } = canvas;
      canvas.width = Math.max(1, Math.floor(clientWidth * ratio));
      canvas.height = Math.max(1, Math.floor(clientHeight * ratio));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const draw = () => {
      tick += 1;
      const { width, height: h } = canvas;
      ctx.clearRect(0, 0, width, h);
      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, colors[0]);
      gradient.addColorStop(1, colors[1]);
      ctx.fillStyle = gradient;

      if (analyser && active) analyser.getByteFrequencyData(buffer);
      const step = width / bars;
      const barWidth = Math.max(2, step * 0.55);
      const usable = Math.floor(buffer.length * 0.7);

      for (let i = 0; i < bars; i += 1) {
        // Mirror so loud low frequencies sit in the centre.
        const centreDistance = Math.abs(i - bars / 2) / (bars / 2);
        const bin = Math.min(usable - 1, Math.floor(centreDistance * usable));
        const value = analyser && active ? buffer[bin] / 255 : 0;
        const idle = 0.04 + 0.02 * Math.sin(tick / 20 + i / 3);
        const amplitude = Math.max(idle, value) * h * 0.9;
        const x = i * step + (step - barWidth) / 2;
        ctx.globalAlpha = active ? 0.95 : 0.35;
        ctx.beginPath();
        ctx.roundRect(x, (h - amplitude) / 2, barWidth, Math.max(3, amplitude), barWidth / 2);
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [analyser, active, colors, bars]);

  return <canvas ref={canvasRef} role="img" aria-label={label} className="w-full" style={{ height }} />;
}

/** Subscribes to an analyser and writes its level to a CSS transform without re-rendering React. */
export function useLevelScale(analyser, active, { min = 1, range = 0.35 } = {}) {
  const ref = useRef(null);
  useEffect(() => {
    if (!analyser || !active) {
      if (ref.current) ref.current.style.transform = `scale(${min})`;
      return undefined;
    }
    const buffer = new Uint8Array(analyser.frequencyBinCount);
    let frame;
    const loop = () => {
      if (ref.current) ref.current.style.transform = `scale(${min + readLevel(analyser, buffer) * range})`;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [analyser, active, min, range]);
  return ref;
}
