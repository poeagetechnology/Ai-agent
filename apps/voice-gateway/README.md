# Voice gateway

Bridges Exotel AgentStream's bidirectional 24 kHz PCM WebSocket to OpenAI Realtime. The gateway authenticates Exotel streams with HTTP Basic Auth and uses a server-side service token for lead/call updates.

Configure the Exotel Voicebot applet for a 24 kHz stream. Do not log or persist raw audio or transcripts. Human handoff is activated only when `HUMAN_HANDOFF_ENABLED=true` and the Exotel flow routes the Voicebot applet to a human Connect applet.
