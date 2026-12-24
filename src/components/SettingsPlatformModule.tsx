import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Landmark,
  LogOut,
  MessageCircle,
  Moon,
  Palette,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_PLATFORM_BRANDING,
  getPlatformBillingConfig,
  getPlatformBrandingConfig,
  logAudit,
  savePlatformBillingConfig,
  savePlatformBrandingConfig,
  updateTenantSettings,
  upsertTenantDoc,
} from '../services/firestoreService';
import { formatCurrency, formatDateTime, makeId } from '../lib/permissions';
import { compressLogoImage, isSafeImageUrl } from '../lib/imageUpload';
import { PLAN_OPTIONS, getPlanOption } from '../lib/plans';
import { isSafeHttpsUrl, validateQrisPayload } from '../lib/qris';
import { QrisDisplay } from './QrisDisplay';
import {
  AuditLog,
  BackupRecord,
  Invoice,
  PlanId,
  PlatformBillingConfig,
  PlatformBrandingConfig,
  Product,
  Sale,
  Tenant,
  TenantMember,
} from '../types/retail';

function normalizeWhatsappNumber(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

interface SettingsProps {
  tenant: Tenant;
  member: TenantMember;
  invoices: Invoice[];
  backups: BackupRecord[];
  auditLogs: AuditLog[];
  products: Product[];
  sales: Sale[];
  isPlatformAdmin?: boolean;
  onRefresh: () => Promise<void>;
}

export function SettingsModule({
  tenant,
  member,
  invoices,
  backups,
  auditLogs,
  products,
  sales,
  isPlatformAdmin = false,
  onRefresh,
}: SettingsProps) {
  const canEditLogo =
    isPlatformAdmin || member.roleId === 'owner' || tenant.ownerUid === member.uid;
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'branding' | 'qris' | 'billing' | 'backup' | 'audit' | 'support'>('branding');
  const [form, setForm] = useState({
    name: tenant.name,
    logoUrl: tenant.logoUrl || '',
    brandColor: tenant.brandColor,
    subdomain: tenant.subdomain || `${tenant.slug}.pv2.com`,
    customDomain: tenant.customDomain || '',
    taxRate: String(tenant.taxRate),
    phone: tenant.phone || '',
    address: tenant.address || '',
    receiptFooter: tenant.receiptFooter || '',
  });
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [qrisForm, setQrisForm] = useState({
    qrisPayload: tenant.qrisPayload || '',
    qrisMerchantName: tenant.qrisMerchantName || '',
    qrisImageUrl: tenant.qrisImageUrl || '',
  });
  const [qrisError, setQrisError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [billingConfig, setBillingConfig] = useState<PlatformBillingConfig | null>(null);
  const [billingLoaded, setBillingLoaded] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [showInlineBankForm, setShowInlineBankForm] = useState(false);
  const [inlineBankForm, setInlineBankForm] = useState({
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    secondaryBankName: '',
    secondaryAccountNumber: '',
    secondaryAccountHolder: '',
    whatsappNumber: '',
    paymentInstructions: '',
  });
  const [inlineBankError, setInlineBankError] = useState('');

  useEffect(() => {
    let active = true;
    getPlatformBillingConfig().then((cfg) => {
      if (!active) return;
      setBillingConfig(cfg);
      if (cfg) {
        setInlineBankForm({
          bankName: cfg.bankName || '',
          accountNumber: cfg.accountNumber || '',
          accountHolder: cfg.accountHolder || '',
          secondaryBankName: cfg.secondaryBankName || '',
          secondaryAccountNumber: cfg.secondaryAccountNumber || '',
          secondaryAccountHolder: cfg.secondaryAccountHolder || '',
          whatsappNumber: cfg.whatsappNumber || '',
          paymentInstructions: cfg.paymentInstructions || '',
        });
      }
      setBillingLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCopyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSaveInlineBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineBankError('');
    if (inlineBankForm.bankName.trim().length < 2 || inlineBankForm.accountNumber.trim().length < 4 || inlineBankForm.accountHolder.trim().length < 2) {
      setInlineBankError('Nama bank, nomor rekening, dan atas nama wajib diisi dengan benar.');
      return;
    }
    setBusy(true);
    try {
      const saved = await savePlatformBillingConfig(inlineBankForm);
      setBillingConfig(saved);
      setShowInlineBankForm(false);
      setFeedback('Rekening pembayaran langganan resmi berhasil disimpan dan langsung tampil untuk semua perusahaan.');
    } catch (err) {
      setInlineBankError(err instanceof Error ? err.message : 'Gagal menyimpan rekening pembayaran.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveQris = async (e: React.FormEvent) => {
    e.preventDefault();
    setQrisError('');
    setFeedback('');

    const payload = qrisForm.qrisPayload.trim();
    const imgUrl = qrisForm.qrisImageUrl.trim();
    let merchantName = qrisForm.qrisMerchantName.trim();

    if (payload) {
      const check = validateQrisPayload(payload);
      if (!check.valid) {
        setQrisError(check.error || 'Payload QRIS tidak valid.');
        return;
      }
      if (!merchantName && check.merchantName) {
        merchantName = check.merchantName;
      }
    }

    if (imgUrl && !isSafeHttpsUrl(imgUrl)) {
      setQrisError('URL gambar QRIS harus diawali https:// atau http://');
      return;
    }

    setBusy(true);
    try {
      await updateTenantSettings(tenant.id, {
        qrisPayload: payload,
        qrisMerchantName: merchantName,
        qrisImageUrl: imgUrl,
      });
      setQrisForm((prev) => ({ ...prev, qrisMerchantName: merchantName }));
      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        'QRIS_UPDATED',
        'settings',
        payload
          ? `Memperbarui QRIS dinamis merchant (${merchantName || tenant.name}).`
          : imgUrl
            ? 'Memperbarui gambar QRIS statis perusahaan.'
            : 'Menghapus konfigurasi QRIS perusahaan.',
        tenant.id,
      );
      setFeedback('Konfigurasi QRIS berhasil disimpan dan langsung aktif di Point of Sale.');
      await onRefresh();
    } catch (err) {
      setQrisError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan QRIS.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEditLogo) return;
    setUploadingLogo(true);
    setLogoError('');
    try {
      const compressed = await compressLogoImage(file);
      setForm((prev) => ({ ...prev, logoUrl: compressed }));
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Gagal memproses logo perusahaan.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setLogoError('');
    setFeedback('');
    const cleanLogo = form.logoUrl.trim();
    if (canEditLogo && cleanLogo && !isSafeImageUrl(cleanLogo)) {
      setLogoError('URL logo harus diawali https:// atau http://, atau unggah file JPG/PNG/WebP.');
      return;
    }
    setBusy(true);
    try {
      await updateTenantSettings(tenant.id, {
        name: form.name.trim(),
        ...(canEditLogo ? { logoUrl: cleanLogo } : {}),
        brandColor: form.brandColor,
        subdomain: form.subdomain.trim(),
        customDomain: form.customDomain.trim(),
        taxRate: Math.max(0, Math.min(100, Number(form.taxRate) || 0)),
        phone: form.phone.trim(),
        address: form.address.trim(),
        receiptFooter: form.receiptFooter.trim(),
      });
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'SETTINGS_UPDATED', 'settings', `Memperbarui konfigurasi perusahaan & branding ${form.name}.`, tenant.id);
      setFeedback('Pengaturan perusahaan dan branding berhasil disimpan.');
      await onRefresh();
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan branding.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlanChange = async (planId: PlanId) => {
    setBusy(true);
    setFeedback('');
    try {
      const plan = getPlanOption(planId);
      const isFree = planId === 'trial';
      const inv: Invoice = {
        id: makeId('inv'),
        invoiceNo: `PV2-${tenant.slug.toUpperCase().slice(0, 6)}-${Math.floor(100 + Math.random() * 900)}`,
        planId,
        periodLabel: isFree ? 'Trial 14 Hari' : 'Langganan 1 Tahun',
        amount: plan.annualPrice,
        setupFee: 0,
        status: isFree || isPlatformAdmin ? 'paid' : 'pending',
        dueDate: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
        ...(isFree || isPlatformAdmin ? { paidAt: new Date().toISOString() } : {}),
        createdAt: new Date().toISOString(),
      };
      await upsertTenantDoc(tenant.id, 'invoices', inv);
      if (isFree || isPlatformAdmin) {
        await updateTenantSettings(tenant.id, {
          planId,
          subscriptionStatus: isFree ? 'trialing' : 'active',
        });
        setFeedback(`Paket diperbarui ke ${plan.name}${isFree ? '' : ` (${formatCurrency(plan.annualPrice, 'IDR')}/tahun)`}.`);
      } else {
        setSelectedInvoiceId(inv.id);
        setFeedback(
          `Tagihan tahunan ${inv.invoiceNo} sebesar ${formatCurrency(plan.annualPrice, 'IDR')} dibuat. Silakan transfer langsung ke rekening yang tertera di bawah lalu konfirmasi pembayaran.`,
        );
      }
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleMarkInvoicePaid = async (inv: Invoice) => {
    if (!isPlatformAdmin) return;
    setBusy(true);
    setFeedback('');
    try {
      const paidAt = new Date().toISOString();
      await upsertTenantDoc(tenant.id, 'invoices', { ...inv, status: 'paid', paidAt });
      await updateTenantSettings(tenant.id, {
        planId: inv.planId,
        subscriptionStatus: inv.planId === 'trial' ? 'trialing' : 'active',
      });
      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        'INVOICE_PAID',
        'billing',
        `Developer mengonfirmasi pembayaran invoice ${inv.invoiceNo} (paket ${inv.planId}).`,
        inv.id,
      );
      setFeedback(`Pembayaran ${inv.invoiceNo} ditandai lunas dan paket ${inv.planId.toUpperCase()} telah diaktifkan.`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const activePaymentInvoice = useMemo(() => {
    if (selectedInvoiceId) {
      const found = invoices.find((i) => i.id === selectedInvoiceId);
      if (found) return found;
    }
    return invoices.find((i) => i.status === 'pending' || i.status === 'overdue') || null;
  }, [invoices, selectedInvoiceId]);

  const handleDownloadBackup = async () => {
    setBusy(true);
    try {
      const snapshot = {
        exportedAt: new Date().toISOString(),
        tenant,
        productsCount: products.length,
        salesCount: sales.length,
        products,
        sales,
      };
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pv2-backup-${tenant.slug}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);

      const rec: BackupRecord = {
        id: makeId('bkp'),
        label: `Snapshot Manual ${tenant.slug}`,
        type: 'manual_export',
        recordCount: products.length + sales.length,
        status: 'completed',
        triggeredByUid: member.uid,
        createdAt: new Date().toISOString(),
      };
      await upsertTenantDoc(tenant.id, 'backups', rec);
      setFeedback('File snapshot cadangan JSON berhasil diunduh dan tercatat di log.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Pengaturan, Billing & Dukungan
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Branding tenant, 3 metode akses domain, langganan SaaS, cadangan data, dan audit keamanan
        </p>
      </div>

      <div className="inline-flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
        {[
          { id: 'branding', label: 'Branding & Domain' },
          { id: 'qris', label: 'Pembayaran & QRIS' },
          { id: 'billing', label: 'Subscription & Invoice' },
          { id: 'backup', label: 'Backup & Pemulihan' },
          { id: 'audit', label: 'Audit Log' },
          { id: 'support', label: 'Onboarding & Support' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              tab === t.id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300">{feedback}</div>
      )}

      {tab === 'branding' && (
        <form onSubmit={handleSaveBranding} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-4">
          {/* Company Profile Logo Upload — strictly Owner & Developer only */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Logo Profil Perusahaan
                </p>
                <p className="text-[11px] text-slate-500">
                  Tampil di sidebar kiri, header kasir POS, dan Konsol Developer. Khusus akses Owner atau Developer.
                </p>
              </div>
              {!canEditLogo && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  Hanya Baca
                </span>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
              <div
                className="w-20 h-20 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: isSafeImageUrl(form.logoUrl)
                    ? '#FFFFFF'
                    : form.brandColor || '#2563EB',
                }}
              >
                {isSafeImageUrl(form.logoUrl) ? (
                  <img
                    src={form.logoUrl.trim()}
                    alt={`Logo ${form.name}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-center text-white font-bold text-lg">
                    {form.name.slice(0, 2).toUpperCase() || <ImagePlus className="w-6 h-6" />}
                  </div>
                )}
              </div>
              {canEditLogo ? (
                <div className="flex-1 min-w-0 w-full space-y-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleLogoFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => logoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-60"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingLogo ? 'Memproses...' : form.logoUrl ? 'Ganti Logo' : 'Unggah Logo'}
                    </button>
                    {form.logoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm({ ...form, logoUrl: '' });
                          setLogoError('');
                        }}
                        className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        Hapus Logo
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={form.logoUrl.startsWith('data:image/') ? '' : form.logoUrl}
                    onChange={(e) => {
                      setForm({ ...form, logoUrl: e.target.value });
                      setLogoError('');
                    }}
                    placeholder={
                      form.logoUrl.startsWith('data:image/')
                        ? 'Logo tersimpan dari unggahan perangkat (klik Ganti Logo untuk mengubah)'
                        : 'Atau tempel URL logo https://...'
                    }
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  {logoError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{logoError}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hanya akun <strong>Owner</strong> atau <strong>Developer PV2</strong> yang dapat mengunggah atau mengubah logo profil perusahaan.
                </p>
              )}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nama Perusahaan</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Warna Identitas</label>
              <div className="flex items-center gap-2">
                <input type="color" value={form.brandColor} onChange={(e) => setForm({ ...form, brandColor: e.target.value })} className="h-9 w-12 rounded border border-slate-300 p-1" />
                <span className="text-xs font-mono">{form.brandColor}</span>
              </div>
            </div>
          </div>
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <p className="font-semibold text-slate-800 dark:text-slate-200">Tiga Metode Akses Tenant</p>
            <p className="font-mono text-slate-600 dark:text-slate-400">1. Shared path: app.pv2.com/{tenant.slug}</p>
            <p className="font-mono text-slate-600 dark:text-slate-400">2. Subdomain: {form.subdomain}</p>
            <p className="font-mono text-slate-600 dark:text-slate-400">3. Custom domain: {form.customDomain || '(belum dikonfigurasi)'}</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Subdomain Pelanggan</label>
              <input value={form.subdomain} onChange={(e) => setForm({ ...form, subdomain: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Custom Domain</label>
              <input value={form.customDomain} onChange={(e) => setForm({ ...form, customDomain: e.target.value })} placeholder="system.tokoanda.com" className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Pajak Default (%)</label>
              <input type="number" min={0} max={100} value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Telepon / WhatsApp</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Footer Struk POS</label>
            <input value={form.receiptFooter} onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-sm font-medium">
            Simpan Pengaturan
          </button>
        </form>
      )}

      {tab === 'qris' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start max-w-5xl">
          <form onSubmit={handleSaveQris} className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <QrCode className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Konfigurasi QRIS Merchant</h2>
                <p className="text-xs text-slate-500">
                  Masukkan payload QRIS asli toko agar kasir dapat menampilkan QRIS dinamis dengan nominal otomatis yang bisa langsung dipindai pembeli.
                </p>
              </div>
            </div>

            {qrisError && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {qrisError}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">
                String Payload QRIS (Rekomendasi — Dinamis Otomatis)
              </label>
              <textarea
                rows={4}
                value={qrisForm.qrisPayload}
                onChange={(e) => {
                  setQrisForm({ ...qrisForm, qrisPayload: e.target.value });
                  setQrisError('');
                }}
                placeholder="00020101021126..."
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Cara ambil: pindai stiker QRIS merchant toko Anda (GoPay/OVO/BRI/BCA/Mandiri/dll.) memakai aplikasi pemindai QR biasa, salin teks yang dimulai dengan <span className="font-mono">000201</span>, lalu tempel di sini. Sistem otomatis menyisipkan nominal belanja dan menghitung ulang CRC16.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Nama Merchant QRIS (Opsional)</label>
              <input
                value={qrisForm.qrisMerchantName}
                onChange={(e) => setQrisForm({ ...qrisForm, qrisMerchantName: e.target.value })}
                placeholder={tenant.name}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block text-xs font-medium mb-1">
                Atau URL Gambar QRIS Statis (Opsional)
              </label>
              <input
                type="url"
                value={qrisForm.qrisImageUrl}
                onChange={(e) => setQrisForm({ ...qrisForm, qrisImageUrl: e.target.value })}
                placeholder="https://.../qris-toko.png"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Digunakan bila Anda belum mengisi string payload QRIS di atas. Pembeli akan memasukkan nominal secara manual saat memindai.
              </p>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-sm font-medium disabled:opacity-50"
            >
              {busy ? 'Menyimpan...' : 'Simpan Konfigurasi QRIS'}
            </button>
          </form>

          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-medium text-slate-500">Pratinjau QRIS (Simulasi Rp25.000)</p>
            {qrisForm.qrisPayload.trim() || qrisForm.qrisImageUrl.trim() ? (
              <QrisDisplay
                qrisPayload={qrisForm.qrisPayload.trim()}
                qrisMerchantName={qrisForm.qrisMerchantName.trim()}
                qrisImageUrl={qrisForm.qrisImageUrl.trim()}
                amount={25000}
                currency={tenant.currency}
                fallbackName={tenant.name}
                size={220}
              />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-8 text-center text-xs text-slate-500 space-y-2">
                <QrCode className="w-8 h-8 mx-auto text-slate-400" />
                <p>Belum ada QRIS yang dikonfigurasi. Tempel payload QRIS atau URL gambar di sebelah kiri untuk melihat pratinjau yang siap dipindai.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'billing' && (
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {PLAN_OPTIONS.map((p) => {
              const current = tenant.planId === p.id;
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-5 flex flex-col justify-between gap-4 ${
                    current
                      ? 'border-blue-600 dark:border-blue-500 bg-blue-50/40 dark:bg-blue-950/25'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</h3>
                      {current && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{p.detail}</p>
                    <div className="mt-3">
                      <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatCurrency(p.annualPrice, 'IDR')}
                        <span className="text-xs font-sans font-normal text-slate-500 ml-1">
                          {p.annualPrice === 0 ? '' : '/tahun'}
                        </span>
                      </p>
                      {p.monthlyEquivalent > 0 && (
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Setara {formatCurrency(p.monthlyEquivalent, 'IDR')}/bln · Tagihan tahunan
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    disabled={busy || current}
                    onClick={() => handlePlanChange(p.id)}
                    className={`w-full py-2 text-xs font-medium rounded-lg transition-colors ${
                      current
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                  >
                    {current ? 'Paket Aktif' : 'Pilih Paket Tahunan'}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Landmark className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Pembayaran Langsung ke Rekening Resmi
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Transfer tagihan tahunan langsung ke rekening pemilik platform tanpa perantara payment gateway.
                  </p>
                </div>
              </div>
              {isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setInlineBankError('');
                    setShowInlineBankForm((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 self-start sm:self-auto"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  {billingConfig ? 'Ubah Rekening Saya' : 'Atur Rekening Saya'}
                </button>
              )}
            </div>

            {showInlineBankForm && isPlatformAdmin && (
              <form onSubmit={handleSaveInlineBank} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                {inlineBankError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                    {inlineBankError}
                  </div>
                )}
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Bank Utama *</label>
                    <input
                      required
                      value={inlineBankForm.bankName}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, bankName: e.target.value })}
                      placeholder="Contoh: BCA / BRI / Mandiri"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Nomor Rekening *</label>
                    <input
                      required
                      value={inlineBankForm.accountNumber}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, accountNumber: e.target.value })}
                      placeholder="Masukkan nomor rekening Anda"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Atas Nama *</label>
                    <input
                      required
                      value={inlineBankForm.accountHolder}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, accountHolder: e.target.value })}
                      placeholder="Nama pemilik rekening"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Bank / E-Wallet 2 (Opsional)</label>
                    <input
                      value={inlineBankForm.secondaryBankName}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, secondaryBankName: e.target.value })}
                      placeholder="Contoh: SeaBank / DANA / BSI"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">No. Rekening / E-Wallet 2</label>
                    <input
                      value={inlineBankForm.secondaryAccountNumber}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, secondaryAccountNumber: e.target.value })}
                      placeholder="Opsional"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Atas Nama 2</label>
                    <input
                      value={inlineBankForm.secondaryAccountHolder}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, secondaryAccountHolder: e.target.value })}
                      placeholder="Opsional"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">No. WhatsApp Konfirmasi Transfer</label>
                    <input
                      value={inlineBankForm.whatsappNumber}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, whatsappNumber: e.target.value })}
                      placeholder="Contoh: 081234567890"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Instruksi Tambahan (Opsional)</label>
                    <input
                      value={inlineBankForm.paymentInstructions}
                      onChange={(e) => setInlineBankForm({ ...inlineBankForm, paymentInstructions: e.target.value })}
                      placeholder="Contoh: Cantumkan kode invoice di berita transfer"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowInlineBankForm(false)}
                    className="px-3.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
                  >
                    {busy ? 'Menyimpan...' : 'Simpan Rekening'}
                  </button>
                </div>
              </form>
            )}

            {!billingLoaded ? (
              <p className="text-xs text-slate-500">Memuat informasi rekening pembayaran...</p>
            ) : !billingConfig ? (
              <div className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400">
                Rekening pembayaran belum diatur.{' '}
                {isPlatformAdmin
                  ? 'Klik tombol "Atur Rekening Saya" di kanan atas atau buka Konsol Developer PV2 → Rekening Pembayaran untuk memasukkan nomor rekening Anda.'
                  : 'Silakan hubungi Developer PV2 untuk mendapatkan nomor rekening tujuan transfer.'}
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-blue-600 dark:text-blue-400">
                    Rekening Utama · {billingConfig.bankName}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-lg font-bold font-mono tracking-wide text-slate-900 dark:text-white break-all">
                      {billingConfig.accountNumber}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopyText(billingConfig.accountNumber, 'primary_acc')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    >
                      {copiedKey === 'primary_acc' ? <Check className="w-3.5 h-3.5 text-blue-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'primary_acc' ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Atas Nama: <span className="font-semibold">{billingConfig.accountHolder}</span>
                  </p>
                </div>

                {billingConfig.secondaryBankName && billingConfig.secondaryAccountNumber && (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Rekening Alternatif · {billingConfig.secondaryBankName}
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-lg font-bold font-mono tracking-wide text-slate-900 dark:text-white break-all">
                        {billingConfig.secondaryAccountNumber}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopyText(billingConfig.secondaryAccountNumber || '', 'secondary_acc')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                      >
                        {copiedKey === 'secondary_acc' ? <Check className="w-3.5 h-3.5 text-blue-600" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'secondary_acc' ? 'Tersalin' : 'Salin'}
                      </button>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Atas Nama: <span className="font-semibold">{billingConfig.secondaryAccountHolder || billingConfig.accountHolder}</span>
                    </p>
                  </div>
                )}

                {activePaymentInvoice && activePaymentInvoice.status !== 'paid' && (() => {
                  const totalDue = activePaymentInvoice.amount + (activePaymentInvoice.setupFee || 0);
                  const waPhone = normalizeWhatsappNumber(billingConfig.whatsappNumber);
                  const waMsg = encodeURIComponent(
                    `Halo Developer PV2, saya sudah melakukan transfer langganan tahunan untuk:\nPerusahaan: ${tenant.name} (${tenant.slug})\nNo. Invoice: ${activePaymentInvoice.invoiceNo}\nPaket: ${activePaymentInvoice.planId.toUpperCase()} (${activePaymentInvoice.periodLabel})\nTotal Transfer: ${formatCurrency(totalDue, 'IDR')}\nMohon dikonfirmasi & diaktifkan.`,
                  );
                  return (
                    <div className="md:col-span-2 p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-blue-900 dark:text-blue-200">
                          Tagihan Aktif untuk Ditransfer: <span className="font-mono">{activePaymentInvoice.invoiceNo}</span>
                        </p>
                        <p className="text-blue-800/90 dark:text-blue-300">
                          Total nominal: <strong className="font-mono text-sm">{formatCurrency(totalDue, 'IDR')}</strong> · Paket{' '}
                          <span className="capitalize font-medium">{activePaymentInvoice.planId}</span> ({activePaymentInvoice.periodLabel})
                        </p>
                        {billingConfig.paymentInstructions && (
                          <p className="text-[11px] text-blue-700/80 dark:text-blue-300/80">
                            {billingConfig.paymentInstructions}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyText(String(totalDue), 'invoice_amt')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 text-xs font-medium text-blue-700 dark:text-blue-200"
                        >
                          {copiedKey === 'invoice_amt' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedKey === 'invoice_amt' ? 'Nominal Disalin' : 'Salin Nominal'}
                        </button>
                        {waPhone && (
                          <a
                            href={`https://wa.me/${waPhone}?text=${waMsg}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Konfirmasi Transfer
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold">Riwayat Tagihan (Invoice)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                    <th className="text-left font-medium px-5 py-3">No. Invoice</th>
                    <th className="text-left font-medium px-5 py-3">Periode</th>
                    <th className="text-left font-medium px-5 py-3">Paket</th>
                    <th className="text-left font-medium px-5 py-3">Status</th>
                    <th className="text-right font-medium px-5 py-3">Jumlah</th>
                    <th className="text-right font-medium px-5 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {invoices.map((inv) => {
                    const statusLabel =
                      inv.status === 'paid'
                        ? 'Lunas'
                        : inv.status === 'overdue'
                          ? 'Jatuh Tempo'
                          : 'Menunggu Transfer';
                    const statusClass =
                      inv.status === 'paid'
                        ? 'text-blue-700 dark:text-blue-400'
                        : inv.status === 'overdue'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400';
                    return (
                      <tr key={inv.id}>
                        <td className="px-5 py-3 font-mono">{inv.invoiceNo}</td>
                        <td className="px-5 py-3">{inv.periodLabel}</td>
                        <td className="px-5 py-3 capitalize">{inv.planId}</td>
                        <td className={`px-5 py-3 font-medium ${statusClass}`}>{statusLabel}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums">
                          {formatCurrency(inv.amount + (inv.setupFee || 0), 'IDR')}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {inv.status !== 'paid' && (
                              <button
                                type="button"
                                onClick={() => setSelectedInvoiceId(inv.id)}
                                className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                Bayar
                              </button>
                            )}
                            {inv.status !== 'paid' && isPlatformAdmin && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleMarkInvoicePaid(inv)}
                                className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium disabled:opacity-50"
                              >
                                Tandai Lunas
                              </button>
                            )}
                            {inv.status === 'paid' && (
                              <span className="text-[11px] text-slate-400">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'backup' && (
        <div className="space-y-4 max-w-2xl">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h2 className="text-sm font-semibold">Ekspor Snapshot Cadangan Tenant</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Setiap transaksi yang dikonfirmasi di modul aplikasi tersimpan otomatis ke database utama. Gunakan tombol ini untuk mengunduh salinan snapshot JSON terpisah sebagai arsip cadangan.
            </p>
            <button onClick={handleDownloadBackup} disabled={busy} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium">
              <Download className="w-4 h-4" />
              Unduh Snapshot Cadangan JSON
            </button>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">Riwayat Backup</div>
            {backups.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">Belum ada ekspor cadangan manual.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {backups.map((b) => (
                  <li key={b.id} className="px-6 py-3 flex justify-between">
                    <span>{b.label} · {b.recordCount} entri</span>
                    <span className="text-slate-500 tabular-nums">{formatDateTime(b.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">Belum ada aktivitas audit log.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="text-left font-medium px-5 py-3">Waktu</th>
                    <th className="text-left font-medium px-5 py-3">Pengguna</th>
                    <th className="text-left font-medium px-5 py-3">Modul</th>
                    <th className="text-left font-medium px-5 py-3">Aktivitas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-5 py-3 text-slate-500 tabular-nums whitespace-nowrap">{formatDateTime(l.createdAt)}</td>
                      <td className="px-5 py-3 font-medium">{l.actorName} ({l.actorRole})</td>
                      <td className="px-5 py-3 uppercase text-[11px] text-slate-500">{l.module}</td>
                      <td className="px-5 py-3 text-slate-700 dark:text-slate-300">{l.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'support' && (
        <div className="grid md:grid-cols-2 gap-6 max-w-4xl">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold">Hybrid Onboarding Guide</h2>
            <ol className="list-decimal list-inside space-y-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <li>Lengkapi identitas perusahaan & pajak di tab Branding.</li>
              <li>Tambahkan cabang & buat produk di modul Produk & Katalog.</li>
              <li>Buka shift kasir di Point of Sale untuk transaksi pertama.</li>
              <li>Atur custom role & pembatasan cabang di SDM & Hak Akses.</li>
            </ol>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold">Dukungan Pelanggan PV2</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Kanal utama bantuan operasional adalah WhatsApp Founder PV2. Notifikasi operasional aplikasi hanya ditampilkan di dalam aplikasi; email digunakan khusus untuk invoice resmi.
            </p>
            <a
              href="https://wa.me/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-500"
            >
              Hubungi Support WhatsApp
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

interface PlatformProps {
  allTenants: Tenant[];
  onSwitchTenant: (tenant: Tenant) => void;
  onCreateTenant?: () => void;
  onRefreshTenants?: () => Promise<void>;
  onSignOut?: () => void;
  standalone?: boolean;
  developerEmail?: string;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  appBranding?: PlatformBrandingConfig;
  onBrandingUpdated?: (cfg: PlatformBrandingConfig) => void;
}

export function PlatformAdminModule({
  allTenants,
  onSwitchTenant,
  onCreateTenant,
  onRefreshTenants,
  onSignOut,
  standalone = false,
  developerEmail,
  darkMode = false,
  onToggleDarkMode,
  appBranding,
  onBrandingUpdated,
}: PlatformProps) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Tenant | null>(null);
  const devLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingDevLogo, setUploadingDevLogo] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    logoUrl: '',
    industry: '',
    phone: '',
    address: '',
    subdomain: '',
    customDomain: '',
    currency: 'IDR' as Tenant['currency'],
    taxRate: '11',
    planId: 'trial' as PlanId,
    subscriptionStatus: 'trialing' as Tenant['subscriptionStatus'],
    receiptFooter: '',
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [billingConfig, setBillingConfig] = useState<PlatformBillingConfig | null>(null);
  const [billingForm, setBillingForm] = useState({
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    secondaryBankName: '',
    secondaryAccountNumber: '',
    secondaryAccountHolder: '',
    whatsappNumber: '',
    paymentInstructions: '',
  });
  const appLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [brandingModalOpen, setBrandingModalOpen] = useState(false);
  const [uploadingAppLogo, setUploadingAppLogo] = useState(false);
  const [currentBranding, setCurrentBranding] = useState<PlatformBrandingConfig>(
    appBranding || DEFAULT_PLATFORM_BRANDING,
  );
  const [brandingForm, setBrandingForm] = useState({
    appName: (appBranding || DEFAULT_PLATFORM_BRANDING).appName,
    badgeText: (appBranding || DEFAULT_PLATFORM_BRANDING).badgeText,
    appLogoUrl: (appBranding || DEFAULT_PLATFORM_BRANDING).appLogoUrl || '',
  });

  useEffect(() => {
    if (!appBranding) return;
    setCurrentBranding(appBranding);
    setBrandingForm({
      appName: appBranding.appName,
      badgeText: appBranding.badgeText,
      appLogoUrl: appBranding.appLogoUrl || '',
    });
  }, [appBranding]);

  useEffect(() => {
    let active = true;
    getPlatformBillingConfig().then((cfg) => {
      if (!active || !cfg) return;
      setBillingConfig(cfg);
      setBillingForm({
        bankName: cfg.bankName || '',
        accountNumber: cfg.accountNumber || '',
        accountHolder: cfg.accountHolder || '',
        secondaryBankName: cfg.secondaryBankName || '',
        secondaryAccountNumber: cfg.secondaryAccountNumber || '',
        secondaryAccountHolder: cfg.secondaryAccountHolder || '',
        whatsappNumber: cfg.whatsappNumber || '',
        paymentInstructions: cfg.paymentInstructions || '',
      });
    });
    getPlatformBrandingConfig().then((cfg) => {
      if (!active || !cfg) return;
      setCurrentBranding(cfg);
      setBrandingForm({
        appName: cfg.appName,
        badgeText: cfg.badgeText,
        appLogoUrl: cfg.appLogoUrl || '',
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const handleAppLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAppLogo(true);
    setError('');
    try {
      const compressed = await compressLogoImage(file);
      setBrandingForm((prev) => ({ ...prev, appLogoUrl: compressed }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses logo aplikasi.');
    } finally {
      setUploadingAppLogo(false);
    }
  };

  const handleSaveAppBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanName = brandingForm.appName.trim();
    const cleanBadge = brandingForm.badgeText.trim();
    const cleanLogo = brandingForm.appLogoUrl.trim();
    if (!cleanName) {
      setError('Nama aplikasi di samping logo wajib diisi.');
      return;
    }
    if (cleanName.length > 60) {
      setError('Nama aplikasi maksimal 60 karakter.');
      return;
    }
    if (!cleanBadge) {
      setError('Teks singkat/inisial badge wajib diisi (maksimal 8 karakter).');
      return;
    }
    if (cleanBadge.length > 8) {
      setError('Teks singkat/inisial badge maksimal 8 karakter.');
      return;
    }
    if (cleanLogo && !isSafeImageUrl(cleanLogo)) {
      setError('URL logo aplikasi harus diawali https:// atau http://, atau unggah file JPG/PNG/WebP.');
      return;
    }
    setBusy(true);
    try {
      const saved = await savePlatformBrandingConfig({
        appName: cleanName,
        badgeText: cleanBadge,
        appLogoUrl: cleanLogo,
      });
      setCurrentBranding(saved);
      onBrandingUpdated?.(saved);
      setBrandingModalOpen(false);
      setFeedback('Logo dan nama aplikasi berhasil diperbarui di halaman Login, Onboarding, dan sidebar.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan logo & nama aplikasi.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetAppBranding = () => {
    setError('');
    setBrandingForm({
      appName: DEFAULT_PLATFORM_BRANDING.appName,
      badgeText: DEFAULT_PLATFORM_BRANDING.badgeText,
      appLogoUrl: '',
    });
  };

  const handleSaveBillingConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (
      billingForm.bankName.trim().length < 2 ||
      billingForm.accountNumber.trim().length < 4 ||
      billingForm.accountHolder.trim().length < 2
    ) {
      setError('Nama bank, nomor rekening, dan atas nama wajib diisi dengan benar.');
      return;
    }
    setBusy(true);
    try {
      const saved = await savePlatformBillingConfig(billingForm);
      setBillingConfig(saved);
      setBillingModalOpen(false);
      setFeedback('Rekening pembayaran langganan berhasil disimpan dan langsung aktif di seluruh perusahaan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rekening pembayaran.');
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allTenants;
    return allTenants.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        (t.email || '').toLowerCase().includes(q),
    );
  }, [allTenants, search]);

  const openEdit = (t: Tenant) => {
    setEditing(t);
    setError('');
    setFeedback('');
    setEditForm({
      name: t.name,
      logoUrl: t.logoUrl || '',
      industry: t.industry || '',
      phone: t.phone || '',
      address: t.address || '',
      subdomain: t.subdomain || `${t.slug}.pv2.com`,
      customDomain: t.customDomain || '',
      currency: t.currency,
      taxRate: String(t.taxRate ?? 0),
      planId: t.planId,
      subscriptionStatus: t.subscriptionStatus,
      receiptFooter: t.receiptFooter || '',
    });
  };

  const handleDevLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingDevLogo(true);
    setError('');
    try {
      const compressed = await compressLogoImage(file);
      setEditForm((prev) => ({ ...prev, logoUrl: compressed }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses logo perusahaan.');
    } finally {
      setUploadingDevLogo(false);
    }
  };

  const handleSaveTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (editForm.name.trim().length < 2) {
      setError('Nama perusahaan minimal 2 karakter.');
      return;
    }
    const cleanLogo = editForm.logoUrl.trim();
    if (cleanLogo && !isSafeImageUrl(cleanLogo)) {
      setError('URL logo harus diawali https:// atau http://, atau unggah file JPG/PNG/WebP.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await updateTenantSettings(editing.id, {
        name: editForm.name.trim(),
        logoUrl: cleanLogo,
        industry: editForm.industry.trim(),
        phone: editForm.phone.trim(),
        address: editForm.address.trim(),
        subdomain: editForm.subdomain.trim(),
        customDomain: editForm.customDomain.trim(),
        currency: editForm.currency,
        taxRate: Math.max(0, Math.min(100, Number(editForm.taxRate) || 0)),
        planId: editForm.planId,
        subscriptionStatus: editForm.subscriptionStatus,
        receiptFooter: editForm.receiptFooter.trim(),
      });
      setEditing(null);
      setFeedback(`Data perusahaan "${editForm.name.trim()}" berhasil diperbarui.`);
      if (onRefreshTenants) {
        await onRefreshTenants();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui data perusahaan.');
    } finally {
      setBusy(false);
    }
  };

  const content = (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          {isSafeImageUrl(currentBranding.appLogoUrl) ? (
            <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              <img
                src={currentBranding.appLogoUrl}
                alt={`Logo ${currentBranding.appName}`}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-lg bg-[#0B1120] text-blue-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
          )}
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Konsol Developer · {currentBranding.appName}
            </h1>
            <p className="text-xs text-slate-500">
              Seluruh perusahaan terdaftar · Isolasi penuh antar perusahaan · Hanya Developer yang dapat melihat &amp; mengubah semua tenant
            </p>
          </div>
        </div>
        {standalone && (
          <div className="flex items-center gap-3 self-start sm:self-auto">
            {developerEmail && (
              <span className="text-xs text-slate-500 hidden sm:inline">{developerEmail}</span>
            )}
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                title={darkMode ? 'Ubah ke Mode Siang' : 'Ubah ke Mode Malam'}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-600" />}
                {darkMode ? 'Mode Siang' : 'Mode Malam'}
              </button>
            )}
            {onSignOut && (
              <button
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar
              </button>
            )}
          </div>
        )}
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300">
          {feedback}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Total Perusahaan</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-2">{allTenants.length}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Status Aktif</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-2 text-blue-700 dark:text-blue-400">
            {allTenants.filter((t) => t.subscriptionStatus === 'active').length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Paket Berbayar</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-2">
            {allTenants.filter((t) => t.planId !== 'trial').length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Uji Coba (Trial)</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-2">
            {allTenants.filter((t) => t.planId === 'trial').length}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama perusahaan, slug, atau email pemilik..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setError('');
              setBrandingForm({
                appName: currentBranding.appName,
                badgeText: currentBranding.badgeText,
                appLogoUrl: currentBranding.appLogoUrl || '',
              });
              setBrandingModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70"
          >
            <Palette className="w-3.5 h-3.5" />
            Logo &amp; Nama Aplikasi
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setBillingModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-xs font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-950/70"
          >
            <Landmark className="w-3.5 h-3.5" />
            {billingConfig ? 'Rekening Pembayaran' : 'Atur Rekening Pembayaran'}
          </button>
          {onRefreshTenants && (
            <button
              type="button"
              onClick={() => onRefreshTenants()}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Muat Ulang Daftar
            </button>
          )}
          {onCreateTenant && (
            <button
              type="button"
              onClick={onCreateTenant}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Tambah Perusahaan
            </button>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300 font-medium">
              {allTenants.length === 0
                ? 'Belum ada perusahaan terdaftar di PV2 Retail.'
                : 'Tidak ada perusahaan yang cocok dengan pencarian.'}
            </p>
            {allTenants.length === 0 && onCreateTenant && (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Klik tombol di bawah untuk membuat perusahaan pertama dan langsung membuka ruang kerjanya.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onCreateTenant}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors shadow-sm"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Perusahaan Pertama
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="text-left font-medium px-5 py-3">Perusahaan</th>
                  <th className="text-left font-medium px-5 py-3">Pemilik (Email)</th>
                  <th className="text-left font-medium px-5 py-3">Slug / Domain</th>
                  <th className="text-left font-medium px-5 py-3">Paket</th>
                  <th className="text-left font-medium px-5 py-3">Status</th>
                  <th className="text-left font-medium px-5 py-3">Diperbarui</th>
                  <th className="text-right font-medium px-5 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold text-white overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700"
                          style={{
                            backgroundColor: isSafeImageUrl(t.logoUrl)
                              ? '#FFFFFF'
                              : t.brandColor || '#2563EB',
                          }}
                        >
                          {isSafeImageUrl(t.logoUrl) ? (
                            <img src={t.logoUrl} alt={t.name} className="w-full h-full object-contain" />
                          ) : (
                            t.name.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white truncate">{t.name}</p>
                          <p className="text-xs text-slate-500 truncate">{t.industry || 'Retail Umum'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{t.email || '—'}</td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500">
                      <p>{t.slug}</p>
                      {t.customDomain && <p className="text-[11px]">{t.customDomain}</p>}
                    </td>
                    <td className="px-5 py-3 text-xs capitalize">{t.planId}</td>
                    <td className="px-5 py-3 text-xs capitalize">
                      <span
                        className={
                          t.subscriptionStatus === 'active'
                            ? 'text-blue-700 dark:text-blue-400 font-medium'
                            : t.subscriptionStatus === 'trialing'
                              ? 'text-blue-600 dark:text-blue-400 font-medium'
                              : 'text-rose-600 font-medium'
                        }
                      >
                        {t.subscriptionStatus}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(t.updatedAt)}
                    </td>
                    <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(t)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:underline"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit Data
                      </button>
                      <button
                        type="button"
                        onClick={() => onSwitchTenant(t)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Masuk Ruang Kerja
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTenant}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Edit Data Perusahaan
                </h3>
                <p className="text-xs text-slate-500 font-mono">Slug: {editing.slug} · ID: {editing.id}</p>
              </div>
              <button type="button" onClick={() => setEditing(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-3.5">
              <div
                className="w-16 h-16 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: isSafeImageUrl(editForm.logoUrl)
                    ? '#FFFFFF'
                    : editing.brandColor || '#2563EB',
                }}
              >
                {isSafeImageUrl(editForm.logoUrl) ? (
                  <img src={editForm.logoUrl} alt={editForm.name} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-white font-bold text-base">
                    {editForm.name.slice(0, 2).toUpperCase() || 'PV'}
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Logo Profil Perusahaan</p>
                <input
                  ref={devLogoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleDevLogoFileChange}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingDevLogo}
                    onClick={() => devLogoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingDevLogo ? 'Memproses...' : editForm.logoUrl ? 'Ganti Logo' : 'Unggah Logo'}
                  </button>
                  {editForm.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setEditForm({ ...editForm, logoUrl: '' })}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nama Perusahaan *</label>
                <input
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Bidang Usaha</label>
                <input
                  value={editForm.industry}
                  onChange={(e) => setEditForm({ ...editForm, industry: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Paket Langganan</label>
                <select
                  value={editForm.planId}
                  onChange={(e) => setEditForm({ ...editForm, planId: e.target.value as PlanId })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="trial">Trial</option>
                  <option value="starter">Starter</option>
                  <option value="growth">Growth</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Status Langganan</label>
                <select
                  value={editForm.subscriptionStatus}
                  onChange={(e) =>
                    setEditForm({ ...editForm, subscriptionStatus: e.target.value as Tenant['subscriptionStatus'] })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="trialing">Trialing</option>
                  <option value="active">Active</option>
                  <option value="past_due">Past Due</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Mata Uang</label>
                <select
                  value={editForm.currency}
                  onChange={(e) => setEditForm({ ...editForm, currency: e.target.value as Tenant['currency'] })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="IDR">IDR</option>
                  <option value="USD">USD</option>
                  <option value="SGD">SGD</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tarif Pajak (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={editForm.taxRate}
                  onChange={(e) => setEditForm({ ...editForm, taxRate: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Subdomain</label>
                <input
                  value={editForm.subdomain}
                  onChange={(e) => setEditForm({ ...editForm, subdomain: e.target.value })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Custom Domain</label>
                <input
                  value={editForm.customDomain}
                  onChange={(e) => setEditForm({ ...editForm, customDomain: e.target.value })}
                  placeholder="system.toko.com"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Telepon / WhatsApp</label>
                <input
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Alamat</label>
                <input
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Footer Struk POS</label>
              <input
                value={editForm.receiptFooter}
                onChange={(e) => setEditForm({ ...editForm, receiptFooter: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {billingModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveBillingConfig}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Rekening Pembayaran Langganan
                </h2>
                <p className="text-xs text-slate-500">
                  Seluruh pembayaran langganan tahunan perusahaan akan diarahkan langsung ke rekening ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBillingModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Rekening Utama (Wajib)</p>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Nama Bank *</label>
                  <input
                    required
                    value={billingForm.bankName}
                    onChange={(e) => setBillingForm({ ...billingForm, bankName: e.target.value })}
                    placeholder="Contoh: BCA / BRI / Mandiri"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nomor Rekening *</label>
                  <input
                    required
                    value={billingForm.accountNumber}
                    onChange={(e) => setBillingForm({ ...billingForm, accountNumber: e.target.value })}
                    placeholder="Nomor rekening Anda"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Atas Nama Pemilik Rekening *</label>
                <input
                  required
                  value={billingForm.accountHolder}
                  onChange={(e) => setBillingForm({ ...billingForm, accountHolder: e.target.value })}
                  placeholder="Nama lengkap sesuai buku tabungan"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Rekening Alternatif / E-Wallet (Opsional)
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Bank / E-Wallet</label>
                  <input
                    value={billingForm.secondaryBankName}
                    onChange={(e) => setBillingForm({ ...billingForm, secondaryBankName: e.target.value })}
                    placeholder="Contoh: SeaBank / DANA / BSI"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nomor Rekening / HP</label>
                  <input
                    value={billingForm.secondaryAccountNumber}
                    onChange={(e) => setBillingForm({ ...billingForm, secondaryAccountNumber: e.target.value })}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Atas Nama</label>
                <input
                  value={billingForm.secondaryAccountHolder}
                  onChange={(e) => setBillingForm({ ...billingForm, secondaryAccountHolder: e.target.value })}
                  placeholder="Opsional"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nomor WhatsApp Konfirmasi Transfer</label>
                <input
                  value={billingForm.whatsappNumber}
                  onChange={(e) => setBillingForm({ ...billingForm, whatsappNumber: e.target.value })}
                  placeholder="Contoh: 081234567890"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Instruksi Pembayaran (Opsional)</label>
                <textarea
                  rows={2}
                  value={billingForm.paymentInstructions}
                  onChange={(e) => setBillingForm({ ...billingForm, paymentInstructions: e.target.value })}
                  placeholder="Contoh: Sertakan nomor invoice pada catatan transfer lalu kirim bukti ke WhatsApp."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBillingModalOpen(false)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
              >
                {busy ? 'Menyimpan...' : 'Simpan Rekening'}
              </button>
            </div>
          </form>
        </div>
      )}

      {brandingModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAppBranding}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Logo &amp; Nama Aplikasi
                </h2>
                <p className="text-xs text-slate-500">
                  Khusus Developer. Perubahan langsung tampil di halaman Login, Onboarding, sidebar, dan Konsol Developer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBrandingModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            {/* Live Preview on Pastel Login Background */}
            <div className="relative overflow-hidden rounded-xl border border-[#dcebff] dark:border-sky-900/60 p-4 space-y-2 bg-gradient-to-br from-[#f2f8ff] via-[#e8f3ff] to-[#dceeff]">
              <div className="pointer-events-none absolute -right-8 -top-8 w-28 h-28 rounded-full bg-[#cfe6ff]/80" />
              <div className="relative z-10 space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#526c91]">
                  Pratinjau di Halaman Login
                </p>
                <div className="inline-flex items-center gap-2.5">
                  {isSafeImageUrl(brandingForm.appLogoUrl) ? (
                    <div className="w-9 h-9 rounded-xl bg-white overflow-hidden flex items-center justify-center shrink-0 border border-[#dcebff] shadow-[0_6px_16px_rgba(14,76,160,0.12)]">
                      <img
                        src={brandingForm.appLogoUrl.trim()}
                        alt="Pratinjau logo aplikasi"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#007aff] to-[#005ad6] flex items-center justify-center font-bold text-xs text-white shrink-0 shadow-[0_8px_18px_rgba(0,122,255,0.28)]">
                      {(brandingForm.badgeText.trim() || 'PV2').slice(0, 4)}
                    </div>
                  )}
                  <span className="text-sm font-bold tracking-tight text-[#0b2545] truncate">
                    {brandingForm.appName.trim() || DEFAULT_PLATFORM_BRANDING.appName}
                  </span>
                </div>
              </div>
            </div>

            {/* Logo Uploader */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Gambar Logo Aplikasi
              </p>
              <input
                ref={appLogoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleAppLogoFileChange}
                className="hidden"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingAppLogo}
                  onClick={() => appLogoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-60"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingAppLogo
                    ? 'Memproses...'
                    : brandingForm.appLogoUrl
                      ? 'Ganti Logo'
                      : 'Unggah Logo'}
                </button>
                {brandingForm.appLogoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setBrandingForm((prev) => ({ ...prev, appLogoUrl: '' }));
                      setError('');
                    }}
                    className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    Hapus Gambar
                  </button>
                )}
              </div>
              <input
                type="text"
                value={brandingForm.appLogoUrl.startsWith('data:image/') ? '' : brandingForm.appLogoUrl}
                onChange={(e) => {
                  setBrandingForm((prev) => ({ ...prev, appLogoUrl: e.target.value }));
                  setError('');
                }}
                placeholder={
                  brandingForm.appLogoUrl.startsWith('data:image/')
                    ? 'Logo tersimpan dari unggahan perangkat (klik Ganti Logo untuk mengubah)'
                    : 'Atau tempel URL logo https://...'
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <p className="text-[11px] text-slate-500">
                Format JPG, PNG, atau WebP (maks. 256×256 otomatis dikompresi). Jika kosong, kotak logo menampilkan inisial badge di bawah.
              </p>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Inisial Badge *</label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={brandingForm.badgeText}
                  onChange={(e) => setBrandingForm({ ...brandingForm, badgeText: e.target.value })}
                  placeholder="PV2"
                  className="w-full px-3 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <p className="text-[10px] text-slate-500 mt-1">Maks. 8 karakter</p>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">
                  Nama Aplikasi (Kata di Samping Logo) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={brandingForm.appName}
                  onChange={(e) => setBrandingForm({ ...brandingForm, appName: e.target.value })}
                  placeholder="PV2 Retail"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <p className="text-[10px] text-slate-500 mt-1">Maks. 60 karakter</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleResetAppBranding}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Default
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBrandingModalOpen(false)}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy || uploadingAppLogo}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Branding'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );

  if (standalone) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-4 sm:p-6 lg:p-8">
        <div className="max-w-[1440px] mx-auto">{content}</div>
      </div>
    );
  }

  return content;
}
