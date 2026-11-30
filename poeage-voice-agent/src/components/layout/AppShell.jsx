import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bot, History, LayoutDashboard, LogOut, MailWarning, Menu, MessageSquare, Mic, Settings, Shield, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Brand } from '../ui/Brand.jsx';
import { Avatar } from '../ui/Feedback.jsx';
import { resendVerificationEmail } from '../../services/authService.js';
import { friendlyError } from '../../lib/errors.js';
import { COMPANY } from '../../lib/constants.js';

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/voice', label: 'Voice', icon: Mic },
  { to: '/chat', label: 'Text chat', icon: MessageSquare },
  { to: '/history', label: 'History', icon: History },
  { to: '/agents', label: 'Agents', icon: Bot },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const MOBILE_TABS = NAV.slice(0, 4);

const linkClass = ({ isActive }) =>
  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
    isActive ? 'bg-brand-500/15 text-white ring-1 ring-inset ring-brand-500/30' : 'text-slate-400 hover:bg-white/5 hover:text-white'
  }`;

function NavLinks({ isAdmin, onNavigate }) {
  return (
    <nav className="flex flex-col gap-1" aria-label="Main">
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className={linkClass} onClick={onNavigate}>
          <Icon className="h-5 w-5" />
          {label}
        </NavLink>
      ))}
      {isAdmin && (
        <NavLink to="/admin" className={linkClass} onClick={onNavigate}>
          <Shield className="h-5 w-5" />
          Admin
        </NavLink>
      )}
    </nav>
  );
}

function UserCard() {
  const { user, profile, isAdmin, signOut } = useAuth();
  const name = profile?.displayName || user?.displayName || user?.email;
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-navy-900/60 p-3">
      <Avatar name={name} src={profile?.photoURL || user?.photoURL} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-white">{name}</p>
        <p className="truncate text-xs text-slate-500">{isAdmin ? 'Administrator' : user?.email}</p>
      </div>
      <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white">
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}

function VerifyBanner() {
  const { user, refreshUser } = useAuth();
  const toast = useToast();
  const [sending, setSending] = useState(false);
  if (!user || user.emailVerified || user.providerData.every((p) => p.providerId !== 'password')) return null;

  const resend = async () => {
    setSending(true);
    try {
      await resendVerificationEmail();
      toast.success('Verification email sent. Check your inbox.');
    } catch (error) {
      toast.error(friendlyError(error));
    } finally {
      setSending(false);
    }
  };

  const check = async () => {
    try {
      await refreshUser();
      toast.info('Account status refreshed.');
    } catch (error) {
      toast.error(friendlyError(error));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
      <MailWarning className="h-4 w-4 shrink-0" />
      <span className="flex-1">Please verify your email address ({user.email}).</span>
      <button type="button" onClick={resend} disabled={sending} className="font-medium underline underline-offset-2 disabled:opacity-60">
        Resend email
      </button>
      <button type="button" onClick={check} className="font-medium underline underline-offset-2">
        I have verified
      </button>
    </div>
  );
}

export function AppShell() {
  const { isAdmin } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const fullBleed = location.pathname.startsWith('/voice');

  return (
    <div className="flex h-full min-h-screen">
      <aside className="glass fixed inset-y-0 left-0 z-30 hidden w-64 flex-col justify-between border-y-0 border-l-0 p-4 lg:flex">
        <div className="space-y-8">
          <div className="px-2 pt-2"><Brand /></div>
          <NavLinks isAdmin={isAdmin} />
        </div>
        <div className="space-y-3">
          <UserCard />
          <p className="px-2 text-[11px] leading-snug text-slate-600">© {new Date().getFullYear()} {COMPANY}</p>
        </div>
      </aside>

      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">
        <header className="glass sticky top-0 z-20 flex items-center justify-between border-x-0 border-t-0 px-4 py-3 lg:hidden">
          <Brand />
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" className="rounded-xl border border-white/10 p-2 text-slate-300">
            <Menu className="h-5 w-5" />
          </button>
        </header>

        <VerifyBanner />

        <main className={`flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-10 lg:pt-8 ${fullBleed ? '' : 'mx-auto w-full max-w-6xl'}`}>
          <Outlet />
        </main>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/70" onClick={() => setDrawer(false)} />
          <div className="glass absolute inset-y-0 right-0 flex w-72 max-w-[85%] animate-fade-in flex-col justify-between border-y-0 border-r-0 p-4">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <Brand />
                <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className="rounded-lg p-2 text-slate-400 hover:bg-white/10">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <NavLinks isAdmin={isAdmin} onNavigate={() => setDrawer(false)} />
            </div>
            <UserCard />
          </div>
        </div>
      )}

      <nav className="glass safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-x-0 border-b-0 px-2 pt-1.5 lg:hidden" aria-label="Quick navigation">
        {MOBILE_TABS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium ${isActive ? 'text-brand-300' : 'text-slate-500'}`
            }
          >
            <Icon className="h-5 w-5" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
