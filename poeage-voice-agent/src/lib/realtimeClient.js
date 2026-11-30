import { REALTIME_CALLS_URL } from './constants.js';
import { RealtimeError } from './errors.js';

const CONNECT_TIMEOUT_MS = 15000;

/**
 * Opens a WebRTC connection to the OpenAI Realtime API using a short-lived client secret
 * minted by our Cloud Function. The permanent API key is never available in the browser.
 *
 * @param {object} options
 * @param {string} options.clientSecret  ephemeral key (ek_...)
 * @param {MediaStream} options.stream   local microphone stream
 * @param {(event: object) => void} options.onEvent  parsed data-channel events
 * @param {(stream: MediaStream) => void} options.onRemoteStream
 * @param {(state: 'connected'|'disconnected'|'failed'|'closed') => void} options.onConnectionState
 */
export async function openRealtimeConnection({ clientSecret, stream, onEvent, onRemoteStream, onConnectionState }) {
  const pc = new RTCPeerConnection();
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    try {
      dataChannel.close();
    } catch {
      /* already closed */
    }
    pc.close();
  };

  pc.ontrack = (event) => onRemoteStream?.(event.streams[0] ?? new MediaStream([event.track]));

  for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);

  // The data channel must exist before the offer is created.
  const dataChannel = pc.createDataChannel('oai-events');
  dataChannel.onmessage = (message) => {
    try {
      onEvent?.(JSON.parse(message.data));
    } catch {
      /* ignore malformed frames */
    }
  };

  const opened = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new RealtimeError('Timed out connecting to the voice service.', { code: 'realtime/timeout', retryable: true })),
      CONNECT_TIMEOUT_MS,
    );
    dataChannel.onopen = () => {
      clearTimeout(timer);
      resolve();
    };
    dataChannel.onerror = () => {
      clearTimeout(timer);
      reject(new RealtimeError('The voice channel failed to open.', { code: 'realtime/channel', retryable: true }));
    };
  });
  // Avoid an unhandled rejection if the SDP step fails first.
  opened.catch(() => {});

  dataChannel.onclose = () => {
    // A closed events channel means the session is over (network loss or server-side close).
    if (!closed) onConnectionState?.('failed');
  };
  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (['connected', 'disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
      onConnectionState?.(pc.connectionState);
    }
  };

  try {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    let response;
    try {
      response = await fetch(REALTIME_CALLS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${clientSecret}`, 'Content-Type': 'application/sdp' },
        body: offer.sdp,
        signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS),
      });
    } catch (error) {
      throw new RealtimeError('Could not reach the voice service. Check your network connection.', {
        code: 'realtime/network',
        retryable: true,
      });
    }

    if (!response.ok) {
      const expired = response.status === 401 || response.status === 403;
      throw new RealtimeError(
        expired ? 'The voice session expired before it could start. Please try again.' : 'The voice service rejected the connection.',
        { code: `realtime/http-${response.status}`, retryable: response.status >= 500 || response.status === 429 || expired },
      );
    }

    await pc.setRemoteDescription({ type: 'answer', sdp: await response.text() });
    await opened;
  } catch (error) {
    close();
    throw error;
  }

  return {
    send(event) {
      if (dataChannel.readyState !== 'open') return false;
      dataChannel.send(JSON.stringify(event));
      return true;
    },
    close,
  };
}
