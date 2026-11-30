import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Mic, Languages, ShieldCheck, Waves } from 'lucide-react';
import { Brand } from '../components/ui/Brand.jsx';
import { Button } from '../components/ui/Button.jsx';
import { TextInput } from '../components/ui/Fields.jsx';
import { ErrorNotice } from '../components/ui/Feedback.jsx';
import { loginWithEmail, loginWithGoogle, registerWithEmail, requestPasswordReset } from '../services/authService.js';
import { friendlyError } from '../lib/errors.js';
import { COMPANY } from '../lib/constants.js';

function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <div className="absolute inset-0 bg-gradient-to-br from-navy-800 via-navy-900 to-navy-950" />
        <div className="absolute -right-32 top-1/3 h-96 w-96 animate-float rounded-full bg-brand-500/20 blur-3xl" />
        <div className="absolute -left-20 bottom-10 h-72 w-72 rounded-full bg-cyan-glow/10 blur-3xl" />
        <div className="relative"><Brand /></div>
        <div className="relative space-y-8">
          <h2 className="max-w-md text-4xl font-semibold leading-tight tracking-tight text-white">
            Talk to AI the way you talk to people.
          </h2>
          <ul className="space-y-4 text-slate-300">
            {[
              [Mic, 'Real-time voice conversations with natural interruptions'],
              [Languages, 'Fluent in Tamil and English, including mixed speech'],
              [Waves, 'Live waveform, transcripts and full conversation history'],
              [ShieldCheck, 'Private by design: your data is isolated to your account'],
            ].map(([Icon, text]) => (
              <li key={text} className="flex items-center gap-3 text-sm">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500/15 text-brand-300"><Icon className="h-4 w-4" /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">© {new Date().getFullYear()} {COMPANY}</p>
      </div>

      <div className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden"><Brand /></div>
          <h1 className="text-2xl font-semibold text-white">{title}</h1>
          <p className="mt-1 text-sm text-slate-400">{subtitle}</p>
          <div className="mt-6">{children}</div>
          <div className="mt-6 text-center text-sm text-slate-400">{footer}</div>
        </div>
      </div>
    </div>
  );
}

function GoogleButton({ onError, disabled }) {
  const [loading, setLoading] = useState(false);
  const click = async () => {
    setLoading(true);
    try {
      await loginWithGoogle();
    } catch (error) {
      onError(friendlyError(error));
    } finally {
      setLoading(false);
    }
  };
  return (
    <Button variant="secondary" className="w-full" onClick={click} loading={loading} disabled={disabled}>
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
        <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" />
      </svg>
      Continue with Google
    </Button>
  );
}

const Divider = () => (
  <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-slate-500">
    <span className="h-px flex-1 bg-white/10" />or<span className="h-px flex-1 bg-white/10" />
  </div>
);

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await loginWithEmail(form);
      navigate(location.state?.from || '/dashboard', { replace: true });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to continue your conversations."
      footer={<>New to Poeage? <Link to="/register" className="font-medium text-brand-400 hover:text-brand-300">Create an account</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ErrorNotice message={error} />
        <TextInput label="Email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <TextInput label="Password" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <div className="text-right text-sm"><Link to="/forgot-password" className="text-brand-400 hover:text-brand-300">Forgot password?</Link></div>
        <Button type="submit" className="w-full" loading={loading} disabled={!form.email || !form.password}>Sign in</Button>
      </form>
      <Divider />
      <GoogleButton onError={setError} disabled={loading} />
    </AuthLayout>
  );
}

export function RegisterPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const mismatch = form.confirm && form.password !== form.confirm;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.name.trim().length < 2) return setError('Please enter your name.');
    if (form.password.length < 8) return setError('Password must be at least 8 characters.');
    if (form.password !== form.confirm) return setError('Passwords do not match.');
    setLoading(true);
    try {
      await registerWithEmail(form);
    } catch (err) {
      setError(friendlyError(err));
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Start talking to your AI voice agent in minutes."
      footer={<>Already registered? <Link to="/login" className="font-medium text-brand-400 hover:text-brand-300">Sign in</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ErrorNotice message={error} />
        <TextInput label="Full name" autoComplete="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <TextInput label="Email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <TextInput label="Password" type="password" autoComplete="new-password" hint="At least 8 characters." required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <TextInput label="Confirm password" type="password" autoComplete="new-password" required error={mismatch ? 'Passwords do not match.' : ''} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        <Button type="submit" className="w-full" loading={loading}>Create account</Button>
      </form>
      <Divider />
      <GoogleButton onError={setError} disabled={loading} />
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      // Do not reveal whether an account exists.
      if (err?.code === 'auth/user-not-found') setSent(true);
      else setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="We will email you a link to choose a new one."
      footer={<Link to="/login" className="font-medium text-brand-400 hover:text-brand-300">Back to sign in</Link>}
    >
      {sent ? (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
          If an account exists for {email}, a reset link is on its way.
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <ErrorNotice message={error} />
          <TextInput label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" className="w-full" loading={loading} disabled={!email}>Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  );
}
