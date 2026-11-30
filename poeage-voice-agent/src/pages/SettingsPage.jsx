import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Mic, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useAgents } from '../context/AgentsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Avatar, ConfirmDialog, ErrorNotice, PageHeader, Badge } from '../components/ui/Feedback.jsx';
import { Button } from '../components/ui/Button.jsx';
import { SelectInput, TextInput, Toggle } from '../components/ui/Fields.jsx';
import { Waveform } from '../components/voice/Waveform.jsx';
import { FreeEngineSettings } from '../components/voice/FreeEngineSettings.jsx';
import { appSettings } from '../config/firebase.js';
import { createStreamAnalyser } from '../lib/audioAnalyser.js';
import { DEFAULT_PREFERENCES, LANGUAGE_CHOICES } from '../lib/constants.js';
import { friendlyError } from '../lib/errors.js';
import { deleteAccount, requestPasswordReset, resendVerificationEmail } from '../services/authService.js';
import { updateUserProfile, uploadAvatar } from '../services/userService.js';

function Section({ title, description, children }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-base font-semibold text-white">{title}</h2>
      {description && <p className="mt-1 text-sm text-slate-400">{description}</p>}
      <div className="mt-5 space-y-4">{children}</div>
    </section>
  );
}

function MicrophoneTest() {
  const [state, setState] = useState({ status: 'idle', analyser: null, error: '' });
  const resources = useRef(null);

  const stop = () => {
    resources.current?.dispose?.();
    resources.current?.stream.getTracks().forEach((track) => track.stop());
    resources.current = null;
    setState({ status: 'idle', analyser: null, error: '' });
  };

  useEffect(() => () => {
    resources.current?.dispose?.();
    resources.current?.stream.getTracks().forEach((track) => track.stop());
  }, []);

  const start = async () => {
    setState({ status: 'requesting', analyser: null, error: '' });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const created = createStreamAnalyser(stream);
      resources.current = { stream, dispose: created?.dispose };
      setState({ status: 'listening', analyser: created?.analyser ?? null, error: '' });
    } catch (error) {
      setState({ status: 'error', analyser: null, error: friendlyError(error, 'Microphone test failed.') });
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-white/[0.07] bg-navy-900/60 p-3">
        <Waveform analyser={state.analyser} active={state.status === 'listening'} height={56} label="Microphone level" />
      </div>
      <ErrorNotice message={state.error} />
      <div className="flex items-center gap-3">
        {state.status === 'listening' ? (
          <Button variant="secondary" onClick={stop}>Stop test</Button>
        ) : (
          <Button variant="secondary" icon={Mic} onClick={start} loading={state.status === 'requesting'}>Test microphone</Button>
        )}
        {state.status === 'listening' && <span className="flex items-center gap-1 text-sm text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Speak: the bars should move.</span>}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { user, profile } = useAuth();
  const { activeAgents } = useAgents();
  const toast = useToast();
  const fileRef = useRef(null);

  const [name, setName] = useState(null);
  const [photoURL, setPhotoURL] = useState(undefined);
  const [prefs, setPrefs] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const displayName = name ?? profile?.displayName ?? user.displayName ?? '';
  const photo = photoURL === undefined ? profile?.photoURL ?? user.photoURL ?? null : photoURL;
  const preferences = { ...DEFAULT_PREFERENCES, ...(profile?.preferences || {}), ...(prefs || {}) };
  const dirty = name !== null || photoURL !== undefined || prefs !== null;
  const hasPassword = user.providerData.some((p) => p.providerId === 'password');

  const save = async () => {
    if (displayName.trim().length < 2) return setError('Please enter your name.');
    setSaving(true);
    setError('');
    try {
      await updateUserProfile(user.uid, { displayName, photoURL: photo, preferences });
      setName(null);
      setPhotoURL(undefined);
      setPrefs(null);
      toast.success('Settings saved.');
    } catch (err) {
      setError(friendlyError(err, 'Could not save your settings.'));
    } finally {
      setSaving(false);
    }
  };

  const onFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      setPhotoURL(await uploadAvatar(user.uid, file));
    } catch (err) {
      setError(friendlyError(err, err.message));
    } finally {
      setUploading(false);
    }
  };

  const doDelete = async () => {
    setDeleting(true);
    try {
      await deleteAccount();
    } catch (err) {
      toast.error(friendlyError(err));
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const action = async (fn, success) => {
    try {
      await fn();
      toast.success(success);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Settings"
        actions={<Button onClick={save} loading={saving} disabled={!dirty}>Save changes</Button>}
      />
      <ErrorNotice message={error} />

      <Section title="Profile">
        <div className="flex items-center gap-4">
          <Avatar name={displayName} src={photo} size="lg" />
          <div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={onFile} />
            <Button variant="secondary" size="sm" icon={Camera} loading={uploading} onClick={() => fileRef.current?.click()}>Change photo</Button>
            <p className="mt-1 text-xs text-slate-500">PNG, JPG, WebP or GIF up to 2 MB.</p>
          </div>
        </div>
        <TextInput label="Display name" value={displayName} maxLength={80} onChange={(event) => setName(event.target.value)} />
        <TextInput label="Email" value={user.email || ''} disabled hint="Your sign-in email." />
      </Section>

      <Section title="Voice and chat preferences">
        <SelectInput
          label="Default agent"
          value={preferences.defaultAgentId || ''}
          onChange={(event) => setPrefs({ ...(prefs || {}), defaultAgentId: event.target.value || null })}
          options={[{ value: '', label: 'First available' }, ...activeAgents.map((agent) => ({ value: agent.id, label: agent.name }))]}
        />
        <SelectInput
          label="Preferred language"
          value={preferences.language}
          onChange={(event) => setPrefs({ ...(prefs || {}), language: event.target.value })}
          options={LANGUAGE_CHOICES.map((item) => ({ value: item.id, label: item.label }))}
        />
        <Toggle label="Agent speaks first" description="The agent greets you when a new voice session starts." checked={preferences.autoGreeting} onChange={(value) => setPrefs({ ...(prefs || {}), autoGreeting: value })} />
        <Toggle label="Show live transcript" description="Display the transcript panel in the voice studio." checked={preferences.showTranscript} onChange={(value) => setPrefs({ ...(prefs || {}), showTranscript: value })} />
      </Section>

      <Section title="Free voice engine" description="Browser speech recognition and speech synthesis, with replies from Google's free Gemini tier. These settings stay in this browser.">
        {appSettings.openaiEnabled && (
          <SelectInput
            label="Default engine"
            value={preferences.engine || 'free'}
            onChange={(event) => setPrefs({ ...(prefs || {}), engine: event.target.value })}
            options={[
              { value: 'free', label: 'Free (browser speech + Gemini)' },
              { value: 'openai', label: 'OpenAI Realtime (paid, premium voice)' },
            ]}
          />
        )}
        <FreeEngineSettings />
      </Section>

      <Section title="Microphone" description="Check that your browser can hear you before starting a session.">
        <MicrophoneTest />
      </Section>

      <Section title="Account">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-300">Email status:</span>
          {user.emailVerified ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
          {!user.emailVerified && hasPassword && (
            <Button size="sm" variant="secondary" onClick={() => action(resendVerificationEmail, 'Verification email sent.')}>Resend verification email</Button>
          )}
        </div>
        {hasPassword && (
          <Button variant="secondary" onClick={() => action(() => requestPasswordReset(user.email), 'Password reset email sent.')}>Send password reset email</Button>
        )}
        <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4">
          <h3 className="text-sm font-semibold text-red-300">Delete account</h3>
          <p className="mt-1 text-sm text-slate-400">Permanently removes your profile, agents, conversations and usage history.</p>
          <Button className="mt-3" variant="outlineDanger" icon={Trash2} onClick={() => setConfirmDelete(true)}>Delete my account</Button>
        </div>
      </Section>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete your account?"
        message="This cannot be undone. All of your data will be permanently deleted."
        confirmLabel="Delete everything"
        danger
        loading={deleting}
        onConfirm={doDelete}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
