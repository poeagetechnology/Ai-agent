import { useCallback, useEffect, useState } from 'react';
import './App.css';

const emptyLead = {
  name: '',
  company: '',
  phone: '',
  need: '',
  timeline: '',
  callbackPreference: '',
};

async function apiRequest(path, token, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...options.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, { ...options, headers });
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

function formatDate(value) {
  if (!value) return 'Not yet called';
  return new Date(value).toLocaleString();
}

function App() {
  const [token, setToken] = useState('');
  const [connected, setConnected] = useState(false);
  const [setup, setSetup] = useState(null);
  const [leads, setLeads] = useState([]);
  const [lead, setLead] = useState(emptyLead);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refreshLeads = useCallback(async (adminToken = token) => {
    const result = await apiRequest('/api/leads', adminToken);
    setLeads(result.leads);
    setConnected(true);
  }, [token]);

  useEffect(() => {
    apiRequest('/api/setup-status')
      .then(setSetup)
      .catch(() => setSetup(null));
  }, []);

  // Call status and captured details arrive from the phone agent, so keep the list current.
  useEffect(() => {
    if (!connected) return undefined;
    const timer = setInterval(() => {
      refreshLeads().catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
  }, [connected, refreshLeads]);

  function updateLead(event) {
    const { name, value } = event.target;
    setLead((current) => ({ ...current, [name]: value }));
  }

  async function connect() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await refreshLeads(token);
      setNotice('Connected to the lead workspace.');
    } catch (requestError) {
      setConnected(false);
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveLead(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/leads', token, {
        method: 'POST',
        body: JSON.stringify({ ...lead, consent }),
      });
      setLead(emptyLead);
      setConsent(false);
      await refreshLeads();
      setNotice('Lead saved. Outbound calls remain manual and consent-gated.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function callLead(item) {
    if (!window.confirm(`Place one outbound call to ${item.name || item.phone}?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/leads/${encodeURIComponent(item.id)}/call`, token, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
      await refreshLeads();
      setNotice('Call submitted to Exotel. Status will update from provider events.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function optOut(item) {
    if (!window.confirm(`Block future outbound calls to ${item.phone}?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/leads/${encodeURIComponent(item.id)}/opt-out`, token, {
        method: 'POST',
      });
      await refreshLeads();
      setNotice('Future outbound calls are blocked for this lead.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  const statusLabel = setup?.outboundCallsEnabled
    ? 'Outbound calling enabled'
    : 'Outbound calling disabled';

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Poeage Voice AI home">
          <span className="brand-mark" aria-hidden="true">P</span>
          <span>poeage<span className="brand-muted">voice</span></span>
        </a>
        <div className="topbar-meta">
          <span className={`status-pill ${setup?.outboundCallsEnabled ? 'is-ready' : ''}`}>
            <span className="status-dot" />
            {statusLabel}
          </span>
          <span className="language-label">English + Tamil</span>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">AI PHONE AGENT</p>
          <h1>Lead conversations,<br /><span>handled with care.</span></h1>
          <p className="hero-description">
            Qualify leads in English or Tamil, capture the details that matter,
            and hand off to a person when configured.
          </p>
        </div>
        <div className="hero-orb" aria-hidden="true">
          <div className="orb-ring ring-one" />
          <div className="orb-ring ring-two" />
          <div className="orb-core"><span /></div>
          <div className="wave wave-one" />
          <div className="wave wave-two" />
          <div className="wave wave-three" />
        </div>
      </section>

      <section className="setup-card" aria-labelledby="access-heading">
        <div className="setup-copy">
          <div className="section-icon" aria-hidden="true">01</div>
          <div>
            <h2 id="access-heading">Secure access</h2>
            <p>Enter the local admin token from your .env file. It stays in this browser session only.</p>
          </div>
        </div>
        <form
          className="access-form"
          onSubmit={(event) => {
            event.preventDefault();
            connect();
          }}
        >
          <label className="sr-only" htmlFor="admin-token">Admin token</label>
          <input
            id="admin-token"
            type="password"
            autoComplete="current-password"
            placeholder="Admin token"
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          <button className="button button-dark" type="submit" disabled={busy || !token}>
            {connected ? 'Refresh' : 'Connect'}
          </button>
        </form>
      </section>

      {setup && (!setup.adminConfigured || !setup.aiConfigured || !setup.databaseConfigured ||
        !setup.exotelConfigured || !setup.streamAuthConfigured) && (
        <div className="setup-warning" role="status">
          <strong>Setup still needed.</strong>
          {!setup.adminConfigured && <span> Configure ADMIN_TOKEN.</span>}
          {!setup.aiConfigured && <span> Configure the OpenAI API key.</span>}
          {!setup.databaseConfigured && <span> Configure DATABASE_URL.</span>}
          {!setup.exotelConfigured && <span> Add Exotel account, caller ID, and flow settings.</span>}
          {!setup.streamAuthConfigured && <span> Configure Exotel stream Basic Auth.</span>}
          <span> Calls stay disabled until explicitly enabled.</span>
        </div>
      )}
      {error && <div className="message message-error" role="alert">{error}</div>}
      {notice && <div className="message message-success" role="status">{notice}</div>}

      <div className="workspace-grid">
        <section className="panel lead-panel" aria-labelledby="new-lead-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">QUALIFICATION</p>
              <h2 id="new-lead-heading">Add a lead</h2>
            </div>
            <span className="panel-step">02</span>
          </div>
          <p className="panel-description">
            Add one opted-in lead at a time. The agent will ask about their need,
            timeline, and callback preference.
          </p>
          <form className="lead-form" onSubmit={saveLead}>
            <div className="form-row">
              <label>
                Name <span className="required">*</span>
                <input name="name" value={lead.name} onChange={updateLead} required maxLength={120} />
              </label>
              <label>
                Company
                <input name="company" value={lead.company} onChange={updateLead} maxLength={160} />
              </label>
            </div>
            <label>
              Indian mobile number <span className="required">*</span>
              <input
                name="phone"
                type="tel"
                inputMode="tel"
                placeholder="+91XXXXXXXXXX"
                pattern="\+91[6-9][0-9]{9}"
                value={lead.phone}
                onChange={updateLead}
                required
              />
            </label>
            <label>
              What are they looking for? <span className="required">*</span>
              <textarea name="need" value={lead.need} onChange={updateLead} required maxLength={500} rows={3} />
            </label>
            <div className="form-row">
              <label>
                Timeline
                <input name="timeline" value={lead.timeline} onChange={updateLead} maxLength={160} />
              </label>
              <label>
                Callback preference
                <input name="callbackPreference" value={lead.callbackPreference} onChange={updateLead} maxLength={160} />
              </label>
            </div>
            <label className="consent-check">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} required />
              <span>I confirm this person explicitly agreed to be contacted about this request.</span>
            </label>
            <button className="button button-primary button-wide" type="submit" disabled={!connected || busy || !consent}>
              Save opted-in lead
              <span aria-hidden="true">↗</span>
            </button>
          </form>
          <p className="privacy-note">No call audio or transcript is stored by this starter. Do not enter sensitive personal data.</p>
        </section>

        <section className="panel leads-panel" aria-labelledby="leads-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">CALL WORKSPACE</p>
              <h2 id="leads-heading">Leads <span className="count-badge">{leads.length}</span></h2>
            </div>
            <span className="panel-step">03</span>
          </div>
          {!connected ? (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true">↗</div>
              <h3>Connect to view leads</h3>
              <p>Use your admin token above to load the private call workspace.</p>
            </div>
          ) : leads.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon" aria-hidden="true">+</div>
              <h3>Your lead list is ready</h3>
              <p>Add an opted-in lead to prepare a manual call.</p>
            </div>
          ) : (
            <div className="lead-list">
              {leads.map((item) => {
                const lastCall = item.calls?.[0];
                const blocked = Boolean(item.optedOutAt);
                return (
                  <article className="lead-item" key={item.id}>
                    <div className="lead-avatar" aria-hidden="true">{(item.name || '?').slice(0, 1).toUpperCase()}</div>
                    <div className="lead-main">
                      <div className="lead-title-row">
                        <h3>{item.name || 'New caller'}</h3>
                        <span className={`lead-status ${blocked ? 'is-blocked' : ''}`}>
                          {blocked ? 'Opted out' : item.consentAt ? 'Opted in' : 'Inbound'}
                        </span>
                      </div>
                      <p className="lead-company">{item.company ? `${item.company} · ${item.phone}` : item.phone}</p>
                      <p className="lead-need">{item.need || 'Need not captured yet'}</p>
                      {item.timeline && <p className="lead-need">Timeline: {item.timeline}</p>}
                      {item.callbackPreference && <p className="lead-need">Callback: {item.callbackPreference}</p>}
                      <p className="lead-updated">{formatDate(lastCall?.createdAt)}</p>
                    </div>
                    <div className="lead-actions">
                      {lastCall && <span className="call-state">{lastCall.status.replaceAll('_', ' ').toLowerCase()}</span>}
                      {item.consentAt && !blocked && (
                        <button className="button button-call" type="button" onClick={() => callLead(item)} disabled={!setup?.outboundCallsEnabled || busy}>
                          Call
                        </button>
                      )}
                      {!blocked && (
                        <button className="text-button" type="button" onClick={() => optOut(item)} disabled={busy}>
                          Opt out
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <div className="handoff-note">
            <span className="handoff-icon" aria-hidden="true">↗</span>
            <p><strong>Human handoff</strong> works after the Exotel call flow is configured with a Voicebot followed by a human Connect step.</p>
          </div>
        </section>
      </div>

      <footer className="footer">
        <span>POEAGE VOICE AI</span>
        <span>Manual calls only · explicit consent required · no bulk dialing</span>
      </footer>
    </main>
  );
}

export default App;
