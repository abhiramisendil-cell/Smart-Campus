import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  User,
  Wrench,
} from 'lucide-react';
import {
  loginAccount,
  requestPasswordReset,
  resetPasswordWithCode,
} from '../lib/api';
import type { UserAccount, UserRole } from '../types';
import { CampusoraLogo } from './CampusoraLogo';

interface LoginPageProps {
  onAuthenticated: (user: UserAccount) => void;
}

const ROLE_OPTIONS: Array<{
  role: UserRole;
  label: string;
  subtitle: string;
  demoEmail: string;
  demoPassword: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    role: 'ADMIN',
    label: 'Admin',
    subtitle: 'Full campus control & conflict overrides',
    demoEmail: 'admin@campusora.com',
    demoPassword: 'Admin@123',
    Icon: ShieldCheck,
  },
  {
    role: 'DEPARTMENT',
    label: 'Department',
    subtitle: 'Book resources & track approvals',
    demoEmail: 'cs@campusora.com',
    demoPassword: 'Campus@123',
    Icon: Building2,
  },
  {
    role: 'RESOURCE_MANAGER',
    label: 'Resource Manager',
    subtitle: 'Schedules, verification & maintenance',
    demoEmail: 'manager@campusora.com',
    demoPassword: 'Manager@123',
    Icon: Wrench,
  },
];

export const LoginPage: React.FC<LoginPageProps> = ({ onAuthenticated }) => {
  const [selectedRole, setSelectedRole] = useState<UserRole>('ADMIN');
  const [mode, setMode] = useState<'login' | 'forgot'>('login');

  const [username, setUsername] = useState('admin@campusora.com');
  const [password, setPassword] = useState('Admin@123');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [forgotEmail, setForgotEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [previewResetCode, setPreviewResetCode] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSelectRole = (role: UserRole) => {
    setSelectedRole(role);
    setErrorMsg(null);
    const matched = ROLE_OPTIONS.find((r) => r.role === role);
    if (matched && mode === 'login') {
      setUsername(matched.demoEmail);
      setPassword(matched.demoPassword);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await loginAccount(username.trim(), password);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid username or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await requestPasswordReset(forgotEmail.trim());
      setSuccessMsg(res.message);
      if (res.previewResetCode) setPreviewResetCode(res.previewResetCode);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to request verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await resetPasswordWithCode({
        email: forgotEmail.trim(),
        code: resetCode.trim(),
        newPassword: resetNewPass,
      });
      setSuccessMsg(res.message);
      setPreviewResetCode(null);
      setMode('login');
      setUsername(forgotEmail.trim());
      setPassword(resetNewPass);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setLoading(false);
    }
  };

  const activeDemo = ROLE_OPTIONS.find((r) => r.role === selectedRole) ?? ROLE_OPTIONS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Institutional Panel */}
        <div className="lg:col-span-5 bg-[#172554] text-white p-7 sm:p-8 flex flex-col justify-between gap-8">
          <div className="space-y-6">
            <CampusoraLogo size={42} variant="dark" />

            <div className="space-y-2.5 pt-2">
              <h1 className="font-display font-bold text-2xl leading-snug text-white">
                Smart Campus Resource Booking &amp; Conflict Resolution
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Centralized reservation management for seminar halls, laboratories, conference
                rooms, and shared campus equipment with automated overlap prevention.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-white/10 text-xs">
            <div className="font-semibold text-teal-300 uppercase tracking-wider text-[11px]">
              System Safeguards
            </div>
            <ul className="space-y-2 text-slate-300">
              <li>• Real-time time-slot &amp; capacity conflict detection</li>
              <li>• Priority-based arbitration without overwriting confirmed bookings</li>
              <li>• Role-scoped access for Admin, Department &amp; Resource Manager</li>
            </ul>
          </div>
        </div>

        {/* Right Sign-In Form */}
        <div className="lg:col-span-7 p-7 sm:p-9 space-y-6">
          <div>
            <h2 className="font-display font-bold text-xl text-[#172554]">
              {mode === 'login' ? 'Sign in to CAMPUSORA' : 'Reset Account Password'}
            </h2>
            <p className="text-xs text-[#64748B] mt-1">
              {mode === 'login'
                ? 'Select your role or enter your institutional credentials.'
                : 'Enter your registered campus email to receive a 6-digit verification code.'}
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 font-medium">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 font-medium space-y-1">
              <div>{successMsg}</div>
              {previewResetCode && (
                <div className="font-mono font-bold text-[#172554]">
                  Verification Code: {previewResetCode}
                </div>
              )}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-5">
              {/* 3 Role Tabs */}
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-2">
                  Select Login Role
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {ROLE_OPTIONS.map((opt) => {
                    const Icon = opt.Icon;
                    const active = selectedRole === opt.role;
                    return (
                      <button
                        key={opt.role}
                        type="button"
                        onClick={() => handleSelectRole(opt.role)}
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                          active
                            ? 'bg-blue-50/70 border-[#2563EB] text-[#172554]'
                            : 'bg-white border-slate-200 text-[#475569] hover:border-slate-300'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            active ? 'text-[#2563EB]' : 'text-[#64748B]'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold leading-tight">{opt.label}</div>
                          <div className="text-[10px] text-[#64748B] mt-0.5 leading-snug">
                            {opt.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Username / Email
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      aria-label="Username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="name@campusora.com"
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg bg-white border border-slate-300 focus:border-[#2563EB] focus:outline-none text-sm text-[#1E293B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      aria-label="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full pl-9 pr-10 py-2.5 rounded-lg bg-white border border-slate-300 focus:border-[#2563EB] focus:outline-none text-sm text-[#1E293B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#1E293B] cursor-pointer p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-[#475569] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 text-[#2563EB]"
                  />
                  Remember Me
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setForgotEmail(username);
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className="text-[#2563EB] hover:underline font-medium cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 font-semibold text-sm text-white transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {loading ? 'Signing In...' : `Sign in as ${activeDemo.label}`}
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
                <span>Demo Credentials ({activeDemo.label}):</span>
                <span className="font-mono font-semibold text-[#172554]">
                  {activeDemo.demoEmail} / {activeDemo.demoPassword}
                </span>
              </div>
            </form>
          )}

          {mode === 'forgot' && (
            <div className="space-y-4">
              <form onSubmit={handleRequestReset} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Registered Campus Email
                  </label>
                  <input
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-sm text-[#1E293B]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-lg bg-[#172554] hover:bg-slate-800 text-xs font-semibold text-white cursor-pointer flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4" />
                  Send Verification Code
                </button>
              </form>

              {previewResetCode && (
                <form
                  onSubmit={handleConfirmReset}
                  className="space-y-3 pt-3 border-t border-slate-200"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="6-digit verification code"
                      className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-sm text-[#1E293B] font-mono"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={resetNewPass}
                      onChange={(e) => setResetNewPass(e.target.value)}
                      placeholder="New password (min 6 chars)"
                      className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-sm text-[#1E293B]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 font-semibold text-xs text-white cursor-pointer"
                  >
                    Update Password
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className="w-full py-2 text-xs font-semibold text-[#475569] hover:text-[#172554] cursor-pointer"
              >
                Back to Sign In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
