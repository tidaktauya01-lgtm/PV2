import React, { useState } from 'react';
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
} from 'firebase/auth';
import { CheckCircle2, Eye, EyeOff, Moon, ShieldCheck, Sun } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { isSafeImageUrl } from '../lib/imageUpload';
import { DEFAULT_PLATFORM_BRANDING } from '../services/firestoreService';
import { PlatformBrandingConfig } from '../types/retail';

export const LOGIN_PORTAL_KEY = 'pv2_login_portal';
const REMEMBER_EMAIL_KEY = 'pv2_remember_email';

interface AuthViewProps {
  externalError?: string;
  initialPortal?: 'workspace' | 'developer';
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  appBranding?: PlatformBrandingConfig;
}

export function AuthView({
  externalError = '',
  initialPortal = 'workspace',
  darkMode = false,
  onToggleDarkMode,
  appBranding,
}: AuthViewProps) {
  const brand = appBranding || DEFAULT_PLATFORM_BRANDING;
  const hasLogo = isSafeImageUrl(brand.appLogoUrl);
  const [portal, setPortal] = useState<'workspace' | 'developer'>(initialPortal);
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_EMAIL_KEY));
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(externalError);
  const [notice, setNotice] = useState('');

  React.useEffect(() => {
    if (externalError) setError(externalError);
  }, [externalError]);

  const selectPortal = (next: 'workspace' | 'developer') => {
    setPortal(next);
    setMode('login');
    setError('');
    setNotice('');
    try {
      sessionStorage.setItem(LOGIN_PORTAL_KEY, next);
    } catch {
      // sessionStorage unavailable
    }
  };

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user') return 'Jendela masuk Google ditutup sebelum selesai.';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
      return 'Email atau kata sandi tidak sesuai.';
    }
    if (code === 'auth/user-not-found') return 'Akun dengan email tersebut belum terdaftar.';
    if (code === 'auth/email-already-in-use') return 'Email sudah terdaftar. Silakan masuk.';
    if (code === 'auth/weak-password') return 'Kata sandi minimal 6 karakter.';
    if (code === 'auth/operation-not-allowed') {
      return 'Login Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password). Gunakan tombol Masuk dengan Google untuk akses instan.';
    }
    return err instanceof Error ? err.message : 'Gagal memproses autentikasi.';
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      try {
        sessionStorage.setItem(LOGIN_PORTAL_KEY, portal);
      } catch {
        // ignore
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      try {
        sessionStorage.setItem(LOGIN_PORTAL_KEY, portal);
        if (rememberMe && email.trim()) {
          localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim());
        } else {
          localStorage.removeItem(REMEMBER_EMAIL_KEY);
        }
      } catch {
        // ignore
      }
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (name.trim()) {
          await updateProfile(cred.user, { displayName: name.trim() });
        }
        await sendEmailVerification(cred.user);
        setNotice('Akun berhasil dibuat. Tautan verifikasi email telah dikirim — silakan verifikasi lalu muat ulang.');
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setNotice('Tautan reset kata sandi telah dikirim ke email Anda jika akun terdaftar.');
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#020308] flex items-center justify-center p-5 sm:p-8 select-none">
      {/* Crisp Responsive Dark Glowing Blue Arcs Background matching reference UI */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {/* Top-right sweeping electric blue arc */}
        <div
          className="absolute -top-[28vh] -right-[18vw] w-[82vw] h-[82vw] max-w-[980px] max-h-[980px] min-w-[460px] min-h-[460px] rounded-full border-[5px] sm:border-[7px] border-[#1d6fff] shadow-[0_0_80px_rgba(37,99,235,0.45),inset_0_0_120px_rgba(29,78,216,0.55)]"
          style={{
            background:
              'radial-gradient(circle at 28% 58%, rgba(23, 52, 168, 0.72) 0%, rgba(10, 18, 72, 0.55) 48%, rgba(2, 4, 16, 0.2) 82%)',
          }}
        />

        {/* Bottom-left sweeping electric blue arc */}
        <div
          className="absolute -bottom-[32vh] -left-[20vw] w-[78vw] h-[78vw] max-w-[920px] max-h-[920px] min-w-[440px] min-h-[440px] rounded-full border-[5px] sm:border-[7px] border-[#1d6fff] shadow-[0_0_80px_rgba(37,99,235,0.45),inset_0_0_120px_rgba(29,78,216,0.55)]"
          style={{
            background:
              'radial-gradient(circle at 72% 38%, rgba(23, 52, 168, 0.72) 0%, rgba(10, 18, 72, 0.52) 48%, rgba(2, 4, 16, 0.2) 82%)',
          }}
        />

        {/* Subtle diagonal blue light beam intersecting behind card */}
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[150vmax] h-[2px] rotate-[34deg] opacity-40"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(37,99,235,0.2) 25%, rgba(59,130,246,0.85) 50%, rgba(37,99,235,0.2) 75%, transparent 100%)',
          }}
        />

        {/* Soft ambient center glow */}
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[620px] h-[620px] rounded-full opacity-35 blur-3xl"
          style={{
            background: 'radial-gradient(circle, rgba(37,99,235,0.45) 0%, transparent 68%)',
          }}
        />
      </div>

      {/* Subtle top-left brand lockup */}
      <div className="fixed top-5 left-5 sm:top-7 sm:left-8 z-20 flex items-center gap-2.5 max-w-[65vw]">
        {hasLogo ? (
          <div className="w-8 h-8 rounded-lg bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(37,99,235,0.45)]">
            <img
              src={brand.appLogoUrl}
              alt={`Logo ${brand.appName}`}
              className="w-full h-full object-contain"
            />
          </div>
        ) : (
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-blue-700 flex items-center justify-center font-bold text-xs text-white shrink-0 shadow-[0_0_20px_rgba(37,99,235,0.5)]">
            {brand.badgeText.slice(0, 4)}
          </div>
        )}
        <span className="text-sm font-semibold tracking-tight text-white/90 truncate">
          {brand.appName}
        </span>
      </div>

      {/* Optional top-right Mode Siang / Malam toggle */}
      {onToggleDarkMode && (
        <button
          type="button"
          onClick={onToggleDarkMode}
          title={darkMode ? 'Ubah ke Mode Siang' : 'Ubah ke Mode Malam'}
          className="fixed top-5 right-5 sm:top-7 sm:right-8 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/20 bg-white/[0.06] backdrop-blur-md text-xs font-medium text-white/85 hover:bg-white/[0.12] transition-colors"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-400" />}
          <span className="hidden sm:inline">{darkMode ? 'Mode Siang' : 'Mode Malam'}</span>
        </button>
      )}

      {/* Centered Frosted Glass Login Card */}
      <div className="relative z-10 w-full max-w-[400px] rounded-2xl border border-white/20 bg-[#06091e]/65 backdrop-blur-xl px-7 py-8 sm:px-9 sm:py-10 shadow-[0_24px_80px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.12)]">
        {/* Heading */}
        <h1 className="text-center text-3xl font-bold tracking-tight text-white mb-5">
          {mode === 'login'
            ? portal === 'developer'
              ? 'Developer'
              : 'Login'
            : mode === 'register'
              ? 'Register'
              : 'Reset Sandi'}
        </h1>

        {/* Compact Portal Switcher */}
        <div className="flex p-1 rounded-full bg-white/[0.06] border border-white/15 mb-6">
          <button
            type="button"
            onClick={() => selectPortal('workspace')}
            className={`flex-1 py-1.5 rounded-full text-[11px] font-medium transition-all ${
              portal === 'workspace'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-white/65 hover:text-white'
            }`}
          >
            Owner / Kasir / Staf
          </button>
          <button
            type="button"
            onClick={() => selectPortal('developer')}
            className={`flex-1 py-1.5 rounded-full text-[11px] font-medium transition-all ${
              portal === 'developer'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-white/65 hover:text-white'
            }`}
          >
            Developer PV2
          </button>
        </div>

        {error && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 leading-relaxed">
            {error}
          </div>
        )}

        {notice && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-blue-500/15 border border-blue-400/40 text-xs text-blue-100 flex items-start gap-2 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-blue-400" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-4">
          {mode === 'register' && (
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama lengkap"
              className="w-full rounded-full border border-white/25 bg-white/[0.04] px-5 py-3 text-sm text-white placeholder:text-white/55 focus:outline-none focus:border-blue-400 focus:bg-white/[0.08] transition-colors"
            />
          )}

          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="w-full rounded-full border border-white/25 bg-white/[0.04] px-5 py-3 text-sm text-white placeholder:text-white/55 focus:outline-none focus:border-blue-400 focus:bg-white/[0.08] transition-colors"
          />

          {mode !== 'reset' && (
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-full border border-white/25 bg-white/[0.04] pl-5 pr-12 py-3 text-sm text-white placeholder:text-white/55 focus:outline-none focus:border-blue-400 focus:bg-white/[0.08] transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-white/55 hover:text-white transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          )}

          {mode === 'login' && (
            <div className="flex items-center justify-between px-1 text-xs">
              <label className="inline-flex items-center gap-2 text-white/85 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-blue-500 border-white/40 bg-transparent"
                />
                Ingat saya
              </label>
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  setError('');
                  setNotice('');
                }}
                className="text-white/85 hover:text-blue-300 transition-colors"
              >
                Lupa password?
              </button>
            </div>
          )}

          {/* Crisp Solid White Rounded-Full Primary Button */}
          <button
            type="submit"
            disabled={busy}
            className="w-full mt-2 rounded-full bg-white hover:bg-slate-100 text-[#06091e] text-sm font-semibold py-3 transition-all shadow-[0_8px_24px_rgba(255,255,255,0.16)] disabled:opacity-60"
          >
            {busy
              ? 'Memproses...'
              : mode === 'login'
                ? 'Login'
                : mode === 'register'
                  ? 'Daftar'
                  : 'Kirim Tautan Reset'}
          </button>
        </form>

        {/* Subtle Google Sign-In Alternative */}
        {mode !== 'reset' && (
          <>
            <div className="my-4 flex items-center gap-3 text-[11px] text-white/45">
              <div className="flex-1 h-px bg-white/15" />
              <span>atau</span>
              <div className="flex-1 h-px bg-white/15" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={busy}
              className="w-full flex items-center justify-center gap-2.5 rounded-full border border-white/20 bg-white/[0.05] hover:bg-white/[0.11] text-white text-xs font-medium py-2.5 transition-colors disabled:opacity-60"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              Masuk dengan Google
            </button>
          </>
        )}

        {/* Footer Switch Link */}
        <div className="mt-6 text-center text-xs text-white/70">
          {portal === 'developer' ? (
            mode === 'reset' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setNotice('');
                }}
                className="text-white font-semibold hover:text-blue-300 transition-colors"
              >
                Kembali ke login Developer
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-white/60">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
                Khusus akun pengelola {brand.appName}
              </span>
            )
          ) : mode === 'login' ? (
            <>
              Belum punya akun?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setNotice('');
                }}
                className="text-white font-semibold hover:text-blue-300 transition-colors"
              >
                Daftar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setNotice('');
              }}
              className="text-white font-semibold hover:text-blue-300 transition-colors"
            >
              Kembali ke Login
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
