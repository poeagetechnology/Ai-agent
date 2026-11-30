// Local stand-in for Gemini's OpenAI-compatible streaming endpoint, used only to try the free mode
// without a real key:  node tests/e2e/fake-gemini.mjs   (then run the app with VITE_GEMINI_ENDPOINT=http://127.0.0.1:8788/v1/chat/completions)
import http from 'node:http';

const PORT = 8788;

http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();

    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const request = JSON.parse(body || '{}');
      if (req.headers.authorization !== 'Bearer fake-key') {
        return res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":{"message":"API key not valid"}}');
      }
      const last = request.messages?.at(-1)?.content ?? '';
      const reply = /[\u0B80-\u0BFF]/.test(last)
        ? 'வணக்கம்! நான் உங்களுக்கு எப்படி உதவலாம்? இது ஒரு சோதனை பதில்.'
        : `You said: ${last.slice(0, 80)}. This is a test reply from the local fake Gemini server. How else can I help?`;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const words = reply.split(' ');
      let i = 0;
      const timer = setInterval(() => {
        if (i >= words.length) {
          res.write('data: [DONE]\n\n');
          clearInterval(timer);
          return res.end();
        }
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `${words[i]} ` } }] })}\n\n`);
        i += 1;
        return undefined;
      }, 30);
    });
    return undefined;
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Fake Gemini listening on http://127.0.0.1:${PORT}`));
