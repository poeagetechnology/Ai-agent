import { useEffect, useRef } from 'react';
import { Bot, MessageSquareText, User } from 'lucide-react';

/** Scrolling conversation transcript used by voice, text chat and history views. */
export function TranscriptPanel({ messages, emptyText = 'The conversation will appear here.', typing = false, className = '', title }) {
  const endRef = useRef(null);
  const count = messages.length;
  const lastText = messages[count - 1]?.text;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [count, lastText, typing]);

  return (
    <section className={`card flex min-h-0 flex-col overflow-hidden ${className}`} aria-label="Conversation transcript">
      {title && (
        <header className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-3 text-sm font-medium text-white">
          <MessageSquareText className="h-4 w-4 text-brand-400" />
          {title}
        </header>
      )}
      <div className="flex-1 space-y-3 overflow-y-auto p-4" role="log" aria-live="polite">
        {count === 0 && !typing && <p className="py-10 text-center text-sm text-slate-500">{emptyText}</p>}
        {messages.map((message) => (
          <Bubble key={message.id} message={message} />
        ))}
        {typing && (
          <div className="flex items-center gap-2 text-slate-400" aria-label="Assistant is typing">
            <Bot className="h-4 w-4" />
            <span className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-400" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>
    </section>
  );
}

function Bubble({ message }) {
  const isUser = message.role === 'user';
  const pending = message.status === 'pending' && !message.text;
  return (
    <div className={`flex gap-2.5 ${isUser ? 'flex-row-reverse' : ''}`}>
      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${isUser ? 'bg-brand-500/20 text-brand-300' : 'bg-cyan-400/15 text-cyan-300'}`}>
        {isUser ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
      </span>
      <div
        className={`tamil max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
          isUser ? 'rounded-tr-sm bg-brand-600 text-white' : 'rounded-tl-sm bg-navy-700/80 text-slate-100'
        } ${message.status === 'streaming' ? 'opacity-90' : ''}`}
      >
        {pending ? <span className="text-slate-300">…</span> : message.text}
      </div>
    </div>
  );
}
