import React, { useState } from 'react';
import { ArrowRight, Building2, Check, Copy, LogOut, Moon, Sun, UserCheck } from 'lucide-react';
import { createTenantAtomic, DEFAULT_PLATFORM_BRANDING, joinTenantBySlug } from '../services/firestoreService';
import { isSafeImageUrl } from '../lib/imageUpload';
import { formatCurrency, slugify } from '../lib/permissions';
import { PLAN_OPTIONS } from '../lib/plans';
import { PlanId, PlatformBrandingConfig, Tenant } from '../types/retail';

const POS_VISUAL = '/src/assets/images/pv2_landing_pos_1798017650286.jpg';

interface Props {
  user: { uid: string; email: string; displayName: string };
  canCreateTenant?: boolean;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  appBranding?: PlatformBrandingConfig;
  onCreated: (tenant: Tenant) => void;
  onCancel?: () => void;
  onSignOut: () => void;
}

export function OnboardingView({
  user,
  canCreateTenant = false,
  darkMode = false,
  onToggleDarkMode,
  appBranding,
  onCreated,
  onCancel,
  onSignOut,
}: Props) {
  const brand = appBranding || DEFAULT_PLATFORM_BRANDING;
  const hasLogo = isSafeImageUrl(brand.appLogoUrl);
  const [mode, setMode] = useState<'create' | 'join'>(canCreateTenant ? 'create' : 'join');
  const [joinSlug, setJoinSlug] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [slug, setSlug] = useState('');
  const [industry, setIndustry] = useState('Retail & Perdagangan');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [mainBranchName, setMainBranchName] = useState('Cabang Pusat');
  const [brandColor, setBrandColor] = useState('#2563EB');
  const [currency, setCurrency] = useState<'IDR' | 'USD' | 'SGD'>('IDR');
  const [taxRate, setTaxRate] = useState('11');
  const [planId, setPlanId] = useState<PlanId>('trial');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = slugify(joinSlug);
    if (clean.length < 2) {
      setError('Masukkan kode / slug perusahaan minimal 2 karakter.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const tenant = await joinTenantBySlug(clean, user);
      onCreated(tenant);
    } catch (err) {
      setError(formatOnboardingError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUid = async () => {
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleNameChange = (value: string) => {
    setCompanyName(value);
    if (!slug || slug === slugify(companyName)) {
      setSlug(slugify(value));
    }
  };

  const formatOnboardingError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : 'Gagal membuat ruang kerja perusahaan.';
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('permission')) {
          return 'Izin penulisan database ditolak. Pastikan email Anda sudah terverifikasi dan coba klik sekali lagi.';
        }
        return `Gagal menyimpan ruang kerja: ${parsed.error}`;
      }
    } catch {
      // plain text error
    }
    return raw;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreateTenant) {
      setError('Hanya akun Developer PV2 yang dapat menambahkan perusahaan baru.');
      return;
    }
    const cleanSlug = slugify(slug || companyName);
    if (companyName.trim().length < 2) {
      setError('Nama perusahaan minimal 2 karakter.');
      return;
    }
    if (cleanSlug.length < 2) {
      setError('Slug URL perusahaan minimal 2 karakter huruf atau angka.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const tenant = await createTenantAtomic({
        ownerUid: user.uid,
        ownerEmail: user.email,
        ownerName: user.displayName,
        companyName: companyName.trim(),
        slug: cleanSlug,
        industry,
        phone,
        address,
        brandColor,
        currency,
        taxRate: Number(taxRate) || 0,
        planId,
        mainBranchName,
      });
      onCreated(tenant);
    } catch (err) {
      setError(formatOnboardingError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0 max-w-[60vw]">
            {hasLogo ? (
              <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src={brand.appLogoUrl}
                  alt={`Logo ${brand.appName}`}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-blue-700 flex items-center justify-center font-bold text-xs text-white shrink-0">
                {brand.badgeText.slice(0, 4)}
              </div>
            )}
            <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-white truncate">
              {brand.appName}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline truncate max-w-[200px]">
              {user.email}
            </span>
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                title={darkMode ? 'Ubah ke Mode Siang' : 'Ubah ke Mode Malam'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-600" />}
                <span className="hidden sm:inline">{darkMode ? 'Siang' : 'Malam'}</span>
              </button>
            )}
            {onCancel && (
              <button
                onClick={onCancel}
                className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                Kembali
              </button>
            )}
            <button
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10 grid lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8">
          {canCreateTenant && (
            <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('join');
                  setError('');
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'join'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Gabung Perusahaan (Kasir / Staf)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('create');
                  setError('');
                }}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'create'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Buat Perusahaan Baru (Developer)
              </button>
            </div>
          )}

          {error && (
            <div className="mb-5 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {!canCreateTenant || mode === 'join' ? (
            <div className="space-y-5">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400 mb-2">
                  <UserCheck className="w-4 h-4" />
                  <span>Masuk sebagai Karyawan / Kasir</span>
                </div>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white mb-2">
                  Gabung ke ruang kerja perusahaan
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Masukkan kode (slug) perusahaan dari Owner. Pastikan email akun Anda (<span className="font-medium text-slate-800 dark:text-slate-200">{user.email}</span>) sudah didaftarkan di menu SDM &amp; Hak Akses.
                </p>
              </div>

              <form onSubmit={handleJoinSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Kode / Slug Perusahaan *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={joinSlug}
                    onChange={(e) => setJoinSlug(slugify(e.target.value))}
                    placeholder="Contoh: alsa-store"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Owner dapat melihat dan menyalin kode ini di menu <strong>SDM &amp; Hak Akses → Karyawan</strong>.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-gradient-to-r from-[#0B1120] to-blue-700 text-white text-sm font-medium hover:from-slate-900 hover:to-blue-600 transition-colors disabled:opacity-60"
                >
                  {busy ? 'Memeriksa Akses...' : 'Masuk ke Perusahaan'}
                  {!busy && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
                <div className="min-w-0">
                  <span className="text-slate-400">UID Akun Anda: </span>
                  <span className="font-mono text-slate-700 dark:text-slate-300 break-all">{user.uid}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyUid}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 self-start sm:self-auto shrink-0"
                >
                  {copiedUid ? <Check className="w-3.5 h-3.5 text-blue-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedUid ? 'Tersalin' : 'Salin UID'}
                </button>
              </div>
              {!canCreateTenant && (
                <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 text-xs text-blue-800 dark:text-blue-200">
                  Pembuatan perusahaan baru hanya dapat dilakukan melalui akun <strong>Developer PV2</strong>. Jika Anda pemilik/kasir, masuk menggunakan akun yang sudah dibuatkan atau hubungi Developer untuk menambahkan perusahaan Anda.
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400 mb-2">
                <Building2 className="w-4 h-4" />
                <span>Registrasi Perusahaan (Tenant Baru)</span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white mb-2">
                Siapkan lingkungan aplikasi perusahaan Anda
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
                Setiap perusahaan memperoleh database terisolasi, peran Owner otomatis, cabang utama, dan bagan akun standar.
              </p>

              <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Perusahaan *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={companyName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Contoh: Alsa Store Indonesia"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Slug URL Tenant *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={slug}
                  onChange={(e) => setSlug(slugify(e.target.value))}
                  placeholder="alsa-store"
                  className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <p className="text-[11px] text-slate-500 mt-1 font-mono truncate">
                  app.pv2.com/{slug || 'nama-toko'} · {slug || 'nama-toko'}.pv2.com
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Bidang Usaha
                </label>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option>Retail & Perdagangan</option>
                  <option>Kopi, F&B & Bakery</option>
                  <option>Fashion & Aksesoris</option>
                  <option>Elektronik & Gadget</option>
                  <option>Minimarket & Grosir</option>
                  <option>Kecantikan & Kosmetik</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Cabang Utama
                </label>
                <input
                  type="text"
                  value={mainBranchName}
                  onChange={(e) => setMainBranchName(e.target.value)}
                  placeholder="Cabang Pusat"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Mata Uang
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'IDR' | 'USD' | 'SGD')}
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="IDR">IDR (Rupiah)</option>
                  <option value="USD">USD (Dollar)</option>
                  <option value="SGD">SGD (Singapore)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Tarif Pajak Default (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Warna Identitas
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="h-10 w-12 rounded-lg border border-slate-300 dark:border-slate-700 bg-white p-1 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-400">{brandColor}</span>
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nomor Telepon / WhatsApp
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Alamat Perusahaan
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Kota / alamat kantor pusat"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                Pilih Paket Langganan (Tagihan Per Tahun)
              </label>
              <div className="grid sm:grid-cols-2 gap-3">
                {PLAN_OPTIONS.map((p) => {
                  const active = planId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPlanId(p.id)}
                      className={`text-left p-3.5 rounded-lg border transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</span>
                        {active && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{p.audience}</p>
                      <p className="text-sm font-semibold tabular-nums text-slate-900 dark:text-white mt-2">
                        {p.annualPrice === 0 ? 'Rp0' : `${formatCurrency(p.annualPrice, 'IDR')}/tahun`}
                      </p>
                      {p.monthlyEquivalent > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Setara {formatCurrency(p.monthlyEquivalent, 'IDR')}/bln
                        </p>
                      )}
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{p.detail}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-gradient-to-r from-[#0B1120] to-blue-700 text-white text-sm font-medium hover:from-slate-900 hover:to-blue-600 transition-colors disabled:opacity-60"
            >
              {busy ? 'Menyiapkan Ruang Kerja...' : 'Aktifkan Ruang Kerja Perusahaan'}
              {!busy && <ArrowRight className="w-4 h-4" />}
            </button>
              </form>
            </>
          )}
        </div>

        <aside className="lg:col-span-5 space-y-6">
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="aspect-video overflow-hidden bg-slate-100 dark:bg-slate-800">
              <img
                src={POS_VISUAL}
                alt="Meja kasir modern PV2 Retail"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-2">
                Siap beroperasi dalam hitungan menit
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Setelah ruang kerja dibuat, Anda dapat langsung mengisi katalog produk, membuka shift kasir POS, mengundang tim berdasarkan peran, dan memantau arus kas perusahaan.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
              Konfigurasi otomatis yang disiapkan
            </h3>
            <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Isolasi data tenant tersendiri dan index domain slug</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>7 peran standar (Owner, Super Admin, Manager, Admin, Kasir, Gudang, Keuangan)</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>9 akun dasar Chart of Accounts terhubung ke transaksi POS</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>Cabang pusat awal serta catatan audit log aktif</span>
              </li>
            </ul>
          </div>
        </aside>
      </main>
    </div>
  );
}
