import { Loader2, Mic, Square } from 'lucide-react';
import { useLevelScale } from './Waveform.jsx';

/**
 * Animated microphone orb. Idle: soft pulse. Live: rings expand and the glow follows the
 * louder of the user's microphone and the assistant's voice.
 */
export function MicButton({ status, userAnalyser, assistantAnalyser, speaking, onStart, onStop, disabled }) {
  const live = status === 'live' || status === 'reconnecting';
  const busy = ['requesting-mic', 'connecting', 'ending'].includes(status);
  const glowRef = useLevelScale(speaking === 'assistant' ? assistantAnalyser : userAnalyser, live, { min: 1, range: 0.55 });

  const label = live ? 'End voice session' : busy ? 'Working' : 'Start voice session';
  const tone = speaking === 'assistant' ? 'from-cyan-glow to-brand-500' : 'from-brand-500 to-brand-600';

  return (
    <div className="relative flex h-44 w-44 items-center justify-center sm:h-52 sm:w-52">
      {live && (
        <>
          <span className="absolute h-28 w-28 animate-pulse-ring rounded-full bg-brand-500/40" />
          <span className="absolute h-28 w-28 animate-pulse-ring rounded-full bg-cyan-glow/30 [animation-delay:1.2s]" />
        </>
      )}
      {!live && !busy && <span className="absolute h-28 w-28 animate-pulse rounded-full bg-brand-500/20" />}
      <div ref={glowRef} className={`absolute h-32 w-32 rounded-full bg-gradient-to-br ${tone} opacity-40 blur-xl transition-colors duration-300 will-change-transform`} />
      <button
        type="button"
        onClick={live ? onStop : onStart}
        disabled={disabled || busy}
        aria-label={label}
        aria-pressed={live}
        className={`relative flex h-28 w-28 items-center justify-center rounded-full border border-white/20 bg-gradient-to-br ${tone} text-white shadow-[0_0_50px_-5px_rgb(59_130_246/0.7)] transition hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:scale-100`}
      >
        {busy ? <Loader2 className="h-10 w-10 animate-spin" /> : live ? <Square className="h-9 w-9 fill-current" /> : <Mic className="h-11 w-11" />}
      </button>
    </div>
  );
}
