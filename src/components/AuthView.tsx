import React, { useState } from 'react';
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
} from 'firebase/auth';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { isSafeImageUrl } from '../lib/imageUpload';
import { DEFAULT_PLATFORM_BRANDING } from '../services/firestoreService';
import { PlatformBrandingConfig } from '../types/retail';

export const LOGIN_PORTAL_KEY = 'pv2_login_portal';
const REMEMBER_EMAIL_KEY = 'pv2_remember_email';
const LOGIN_ILLUSTRATION_BG = '/assets/aistudio/c8676680076596f6690ec7324e74feae_b1075dc1.png';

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
  const [parallax, setParallax] = useState({ x: 0, y: 0 });

  React.useEffect(() => {
    if (externalError) setError(externalError);
  }, [externalError]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const x = (e.clientX / window.innerWidth - 0.5) * 14;
    const y = (e.clientY / window.innerHeight - 0.5) * 10;
    setParallax({ x, y });
  };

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
        setNotice(
          'Akun berhasil dibuat. Tautan verifikasi email telah dikirim — silakan verifikasi lalu muat ulang.',
        );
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
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setParallax({ x: 0, y: 0 })}
      className={`relative min-h-screen w-full overflow-hidden flex items-center justify-center p-5 sm:p-8 select-none transition-colors duration-300 ${
        darkMode
          ? 'bg-gradient-to-br from-[#061124] via-[#091c3a] to-[#06142d]'
          : 'bg-gradient-to-br from-[#f2f8ff] via-[#e8f3ff] to-[#dceeff]'
      }`}
    >
      {/* Airy Pastel-Blue Analytics Illustration Backdrop matching reference UI */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {/* Soft curved pastel waves */}
        <div
          className={`absolute -top-24 -right-24 w-[55vw] h-[55vw] max-w-[760px] max-h-[760px] rounded-full transition-colors ${
            darkMode ? 'bg-blue-600/10' : 'bg-[#cfe6ff]/70'
          }`}
          style={{
            transform: `translate3d(${-parallax.x * 0.5}px, ${-parallax.y * 0.5}px, 0)`,
          }}
        />
        <div
          className={`absolute -bottom-32 -left-24 w-[48vw] h-[48vw] max-w-[640px] max-h-[640px] rounded-full transition-colors ${
            darkMode ? 'bg-sky-500/10' : 'bg-[#d8ecff]/75'
          }`}
          style={{
            transform: `translate3d(${parallax.x * 0.4}px, ${parallax.y * 0.4}px, 0)`,
          }}
        />

        {/* Subtle analytics illustration softly blended across wide screens */}
        <div
          className="absolute inset-0 transition-transform duration-700 ease-out"
          style={{
            transform: `translate3d(${-parallax.x * 0.35}px, ${-parallax.y * 0.35}px, 0)`,
          }}
        >
          <img
            src={LOGIN_ILLUSTRATION_BG}
            alt=""
            className={`w-full h-full object-cover object-center animate-login-kenburns ${
              darkMode ? 'opacity-20 mix-blend-screen' : 'opacity-45 mix-blend-multiply'
            }`}
          />
        </div>

        {/* Soft gradient veil so the pure-white Login card stands out crisply */}
        <div
          className={`absolute inset-0 ${
            darkMode
              ? 'bg-gradient-to-b from-[#061124]/60 via-[#07162f]/40 to-[#061124]/70'
              : 'bg-gradient-to-r from-[#f1f7ff]/75 via-[#f6faff]/40 to-[#e6f2ff]/60'
          }`}
        />

        {/* Floating green-to-blue gradient sphere (left-top matching mockup) */}
        <div
          className="hidden sm:block absolute top-[8%] left-[21%] w-24 h-24 rounded-full animate-login-float-slow opacity-90 shadow-[0_18px_40px_rgba(14,165,233,0.22)]"
          style={{
            background: 'linear-gradient(135deg, #4ade80 0%, #22c55e 28%, #0ea5e9 72%, #2563eb 100%)',
          }}
        />

        {/* Floating blue sphere accents */}
        <div
          className="hidden lg:block absolute bottom-[12%] left-[60%] w-24 h-24 rounded-full animate-login-float-med opacity-80 shadow-[0_16px_36px_rgba(0,122,255,0.24)]"
          style={{
            background: 'radial-gradient(circle at 30% 28%, #7cc4ff 0%, #1d8bff 68%, #0066e0 100%)',
          }}
        />
        <div
          className="hidden sm:block absolute -bottom-12 -right-10 w-44 h-44 rounded-full opacity-75"
          style={{
            background: 'radial-gradient(circle at 35% 35%, #8ecaff 0%, #3b9cff 80%)',
          }}
        />

        {/* Floating icon bubbles (BarChart / Settings / Users) matching mockup */}
        <div className="hidden lg:flex flex-col gap-5 absolute top-[29%] left-[23%] animate-login-float-slow">
          {[BarChart3, Settings, Users].map((Icon, idx) => (
            <div
              key={idx}
              className={`w-11 h-11 rounded-full flex items-center justify-center shadow-[0_10px_24px_rgba(11,58,130,0.12)] border ${
                darkMode
                  ? 'bg-[#0f2447]/90 border-sky-700/50 text-sky-400'
                  : 'bg-white border-[#e2eeff] text-[#007aff]'
              }`}
            >
              <Icon className="w-5 h-5" />
            </div>
          ))}
        </div>

        {/* Left decorative analytics plant silhouette */}
        <svg
          viewBox="0 0 120 140"
          className={`hidden md:block absolute bottom-8 left-[3%] w-24 h-28 ${
            darkMode ? 'opacity-25' : 'opacity-85'
          }`}
          fill="none"
        >
          <path d="M40 132 L46 92 H74 L80 132 Z" fill={darkMode ? '#1e3a5f' : '#ffffff'} />
          <path d="M60 92 C60 66 56 46 60 22" stroke="#22c55e" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M60 72 C42 66 28 50 22 36 C38 36 52 46 60 72 Z" fill="#22c55e" />
          <path d="M60 66 C78 60 94 46 100 32 C84 32 70 44 60 66 Z" fill="#4ade80" />
          <path d="M60 44 C48 36 42 20 44 6 C54 14 60 28 60 44 Z" fill="#16a34a" />
          <path d="M60 50 C72 42 80 26 78 12 C68 20 62 34 60 50 Z" fill="#34d399" />
        </svg>
      </div>

      {/* Top-left dynamic brand lockup (Logo + App Name) */}
      <div className="fixed top-5 left-5 sm:top-7 sm:left-8 z-20 flex items-center gap-2.5 max-w-[65vw]">
        {hasLogo ? (
          <div className="w-9 h-9 rounded-xl bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-[0_6px_18px_rgba(14,76,160,0.14)] border border-[#dcebff]">
            <img
              src={brand.appLogoUrl}
              alt={`Logo ${brand.appName}`}
              className="w-full h-full object-contain"
            />
          </div>
        ) : (
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#007aff] to-[#005ad6] flex items-center justify-center font-bold text-xs text-white shrink-0 shadow-[0_8px_20px_rgba(0,122,255,0.3)]">
            {brand.badgeText.slice(0, 4)}
          </div>
        )}
        <span
          className={`text-sm sm:text-base font-bold tracking-tight truncate ${
            darkMode ? 'text-white' : 'text-[#0b2545]'
          }`}
        >
          {brand.appName}
        </span>
      </div>

      {/* Top-right Mode Siang / Malam pill toggle */}
      {onToggleDarkMode && (
        <button
          type="button"
          onClick={onToggleDarkMode}
          title={darkMode ? 'Ubah ke Mode Siang' : 'Ubah ke Mode Malam'}
          className={`fixed top-5 right-5 sm:top-7 sm:right-8 z-20 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-semibold transition-all backdrop-blur-md ${
            darkMode
              ? 'border-sky-800/70 bg-[#0c1d38]/80 text-white hover:bg-[#122a50]'
              : 'border-[#cfe3ff] bg-white/85 text-[#0b2545] hover:bg-white shadow-[0_4px_14px_rgba(14,76,160,0.08)]'
          }`}
        >
          {darkMode ? (
            <Sun className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-[#007aff]" />
          )}
          <span className="hidden sm:inline">{darkMode ? 'Mode Siang' : 'Mode Malam'}</span>
        </button>
      )}

      {/* Centered Pure-White Rounded-3xl Login Card matching reference mockup */}
      <div
        className={`relative z-10 w-full max-w-[410px] rounded-3xl border px-7 py-8 sm:px-9 sm:py-10 transition-colors ${
          darkMode
            ? 'bg-[#0b1a33]/92 border-sky-800/50 shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-xl'
            : 'bg-white border-[#dcebff] shadow-[0_24px_60px_rgba(14,76,160,0.12)]'
        }`}
      >
        {/* Heading + Subtitle */}
        <div className="text-center mb-5">
          <h1
            className={`text-3xl font-bold tracking-tight ${
              darkMode ? 'text-white' : 'text-[#0b2545]'
            }`}
          >
            {mode === 'login'
              ? portal === 'developer'
                ? 'Developer'
                : 'Login'
              : mode === 'register'
                ? 'Register'
                : 'Reset Sandi'}
          </h1>
          <p className={`text-xs mt-1.5 ${darkMode ? 'text-slate-400' : 'text-[#526c91]'}`}>
            {mode === 'login'
              ? 'Masuk ke akun Anda untuk melanjutkan'
              : mode === 'register'
                ? 'Buat akun baru untuk mengakses sistem'
                : 'Masukkan email untuk menerima tautan reset'}
          </p>
        </div>

        {/* Rounded-Full Portal Switcher */}
        <div
          className={`flex p-1 rounded-full mb-5 border ${
            darkMode
              ? 'bg-[#071327] border-sky-900/60'
              : 'bg-[#f1f6ff] border-[#e2eeff]'
          }`}
        >
          <button
            type="button"
            onClick={() => selectPortal('workspace')}
            className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all ${
              portal === 'workspace'
                ? 'bg-[#007aff] text-white shadow-[0_6px_16px_rgba(0,122,255,0.28)]'
                : darkMode
                  ? 'text-slate-400 hover:text-white'
                  : 'text-[#1c3a63] hover:text-[#0b2545]'
            }`}
          >
            Owner / Kasir / Staf
          </button>
          <button
            type="button"
            onClick={() => selectPortal('developer')}
            className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all ${
              portal === 'developer'
                ? 'bg-[#007aff] text-white shadow-[0_6px_16px_rgba(0,122,255,0.28)]'
                : darkMode
                  ? 'text-slate-400 hover:text-white'
                  : 'text-[#1c3a63] hover:text-[#0b2545]'
            }`}
          >
            Developer PV2
          </button>
        </div>

        {error && (
          <div className="mb-4 px-4 py-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-xs text-rose-700 dark:text-rose-200 leading-relaxed">
            {error}
          </div>
        )}

        {notice && (
          <div className="mb-4 px-4 py-2.5 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/70 text-xs text-[#0b3c8a] dark:text-blue-100 flex items-start gap-2 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#007aff]" />
            <span>{notice}</span>
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div className="relative">
              <User
                className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none ${
                  darkMode ? 'text-slate-400' : 'text-[#526c91]'
                }`}
              />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama lengkap"
                className={`w-full rounded-full border pl-11 pr-5 py-3 text-sm transition-colors focus:outline-none focus:border-[#007aff] ${
                  darkMode
                    ? 'bg-[#071327] border-sky-900/70 text-white placeholder:text-slate-500'
                    : 'bg-[#f4f8ff] border-[#d9e8ff] text-[#0b2545] placeholder:text-[#6680a5] focus:bg-white'
                }`}
              />
            </div>
          )}

          <div className="relative">
            <Mail
              className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none ${
                darkMode ? 'text-slate-400' : 'text-[#526c91]'
              }`}
            />
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              className={`w-full rounded-full border pl-11 pr-5 py-3 text-sm transition-colors focus:outline-none focus:border-[#007aff] ${
                darkMode
                  ? 'bg-[#071327] border-sky-900/70 text-white placeholder:text-slate-500'
                  : 'bg-[#f4f8ff] border-[#d9e8ff] text-[#0b2545] placeholder:text-[#6680a5] focus:bg-white'
              }`}
            />
          </div>

          {mode !== 'reset' && (
            <div className="relative">
              <Lock
                className={`w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none ${
                  darkMode ? 'text-slate-400' : 'text-[#526c91]'
                }`}
              />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className={`w-full rounded-full border pl-11 pr-12 py-3 text-sm transition-colors focus:outline-none focus:border-[#007aff] ${
                  darkMode
                    ? 'bg-[#071327] border-sky-900/70 text-white placeholder:text-slate-500'
                    : 'bg-[#f4f8ff] border-[#d9e8ff] text-[#0b2545] placeholder:text-[#6680a5] focus:bg-white'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                className={`absolute right-4 top-1/2 -translate-y-1/2 transition-colors ${
                  darkMode ? 'text-slate-400 hover:text-white' : 'text-[#526c91] hover:text-[#0b2545]'
                }`}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          )}

          {mode === 'login' && (
            <div className="flex items-center justify-between px-1 text-xs pt-0.5">
              <label
                className={`inline-flex items-center gap-2 cursor-pointer ${
                  darkMode ? 'text-slate-300' : 'text-[#1d3961]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[#007aff]"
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
                className="font-medium text-[#007aff] hover:text-[#0062cc] transition-colors"
              >
                Lupa password?
              </button>
            </div>
          )}

          {/* Vibrant Azure Rounded-Full Primary Button */}
          <button
            type="submit"
            disabled={busy}
            className="w-full mt-2 inline-flex items-center justify-center gap-2 rounded-full bg-[#007aff] hover:bg-[#0066e0] text-white text-sm font-semibold py-3 transition-all shadow-[0_10px_24px_rgba(0,122,255,0.3)] disabled:opacity-60"
          >
            <span>
              {busy
                ? 'Memproses...'
                : mode === 'login'
                  ? 'Login'
                  : mode === 'register'
                    ? 'Daftar'
                    : 'Kirim Tautan Reset'}
            </span>
            {!busy && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>

        {/* Outlined Google Sign-In Alternative */}
        {mode !== 'reset' && (
          <>
            <div
              className={`my-4 flex items-center gap-3 text-[11px] ${
                darkMode ? 'text-slate-400' : 'text-[#6a82a4]'
              }`}
            >
              <div className={`flex-1 h-px ${darkMode ? 'bg-sky-900/70' : 'bg-[#e2eeff]'}`} />
              <span>atau</span>
              <div className={`flex-1 h-px ${darkMode ? 'bg-sky-900/70' : 'bg-[#e2eeff]'}`} />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={busy}
              className={`w-full flex items-center justify-center gap-2.5 rounded-full border text-xs font-semibold py-2.5 transition-colors disabled:opacity-60 ${
                darkMode
                  ? 'border-sky-800/70 bg-[#071327] hover:bg-[#0f2242] text-white'
                  : 'border-[#d4e5ff] bg-white hover:bg-[#f4f8ff] text-[#0b2545]'
              }`}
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
        <div
          className={`mt-5 text-center text-xs ${
            darkMode ? 'text-slate-400' : 'text-[#4d6689]'
          }`}
        >
          {portal === 'developer' ? (
            mode === 'reset' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setNotice('');
                }}
                className="text-[#007aff] font-semibold hover:underline transition-colors"
              >
                Kembali ke login Developer
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#007aff]" />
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
                className="text-[#007aff] font-semibold hover:underline transition-colors"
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
              className="text-[#007aff] font-semibold hover:underline transition-colors"
            >
              Kembali ke Login
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
