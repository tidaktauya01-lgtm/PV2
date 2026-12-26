import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut, User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Boxes,
  Building2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Truck,
  UserCog,
  Users,
  Vibrate,
  VibrateOff,
  X,
} from 'lucide-react';
import { auth, PLATFORM_ADMIN_EMAIL } from './lib/firebase';
import { hasPermission } from './lib/permissions';
import { isSafeImageUrl } from './lib/imageUpload';
import { isTapticEnabled, setTapticEnabled, triggerTaptic } from './lib/taptic';
import {
  autoClaimPendingInvites,
  getOrCreateUserProfile,
  getPlatformBrandingConfig,
  getTenantById,
  loadTenantWorkspace,
  loadUserTenants,
  lookupLinkedTenantIds,
  readCachedPlatformBranding,
  seedStarterCatalog,
  TenantWorkspaceData,
  updateTenantDoc,
} from './services/firestoreService';
import { ModuleKey, PlatformBrandingConfig, Tenant, TenantMember, UserProfile } from './types/retail';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthView, LOGIN_PORTAL_KEY } from './components/AuthView';
import { OnboardingView } from './components/OnboardingView';
import { DashboardModule } from './components/DashboardModule';
import { PosModule } from './components/PosModule';
import { InventoryModule, ProductsModule } from './components/CatalogInventoryModule';
import { CrmModule, PurchasingModule } from './components/PurchasingCrmModule';
import { AccountingModule } from './components/AccountingModule';
import { BranchesModule, HrmModule } from './components/HrmBranchesModule';
import { AiAssistantModule, BiModule } from './components/BiAssistantModule';
import { PlatformAdminModule, SettingsModule } from './components/SettingsPlatformModule';

const NAV_ITEMS: { key: ModuleKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'pos', label: 'Point of Sale', icon: ShoppingCart },
  { key: 'products', label: 'Produk & Katalog', icon: Package },
  { key: 'inventory', label: 'Inventaris', icon: Boxes },
  { key: 'purchasing', label: 'Pembelian', icon: Truck },
  { key: 'crm', label: 'Pelanggan (CRM)', icon: Users },
  { key: 'accounting', label: 'Akuntansi', icon: BookOpen },
  { key: 'hrm', label: 'SDM & Hak Akses', icon: UserCog },
  { key: 'branches', label: 'Cabang', icon: Building2 },
  { key: 'bi', label: 'Analisis Bisnis', icon: BarChart3 },
  { key: 'ai', label: 'AI Assistant', icon: Bot },
  { key: 'settings', label: 'Pengaturan', icon: Settings },
  { key: 'platform', label: 'Konsol PV2', icon: ShieldCheck },
];

const EMPTY_WORKSPACE: TenantWorkspaceData = {
  members: [],
  roles: [],
  branches: [],
  categories: [],
  products: [],
  stockMovements: [],
  sales: [],
  cashShifts: [],
  customers: [],
  suppliers: [],
  purchaseOrders: [],
  accounts: [],
  journalEntries: [],
  attendance: [],
  auditLogs: [],
  notifications: [],
  invoices: [],
  backups: [],
};

const AVATAR_FALLBACK = '/src/assets/images/pv2_avatar_owner_1798017650511.jpg';

function RetailApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const [workspace, setWorkspace] = useState<TenantWorkspaceData>(EMPTY_WORKSPACE);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [creatingTenant, setCreatingTenant] = useState(false);
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const [activeBranchId, setActiveBranchId] = useState<string>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('pv2_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });
  const [seeding, setSeeding] = useState(false);
  const [appError, setAppError] = useState('');
  const [portalError, setPortalError] = useState('');
  const [developerConsoleMode, setDeveloperConsoleMode] = useState(false);
  const [autoRoutedCashier, setAutoRoutedCashier] = useState(false);
  const [bypassEmailVerify, setBypassEmailVerify] = useState(false);
  const [appBranding, setAppBranding] = useState<PlatformBrandingConfig>(() =>
    readCachedPlatformBranding(),
  );
  const [tapticOn, setTapticOn] = useState<boolean>(() => isTapticEnabled());

  const isPlatformAdmin = Boolean(
    user && user.emailVerified && user.email === PLATFORM_ADMIN_EMAIL,
  );

  // Sync Tailwind v4 .dark class & persist theme preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('pv2_theme', darkMode ? 'dark' : 'light');
    } catch {
      // storage unavailable
    }
  }, [darkMode]);

  // Fetch global app branding (publicly readable non-PII config) and sync tab title
  useEffect(() => {
    let active = true;
    getPlatformBrandingConfig().then((cfg) => {
      if (active && cfg) setAppBranding(cfg);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (appBranding.appName) {
      document.title = appBranding.appName;
    }
  }, [appBranding.appName]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAppError('');
      if (!u) {
        setProfile(null);
        setTenants([]);
        setActiveTenant(null);
        setWorkspace(EMPTY_WORKSPACE);
        setDeveloperConsoleMode(false);
        setAutoRoutedCashier(false);
        setBypassEmailVerify(false);
        setAuthReady(true);
        return;
      }
      let chosenPortal: 'workspace' | 'developer' = 'workspace';
      try {
        const stored = sessionStorage.getItem(LOGIN_PORTAL_KEY);
        if (stored === 'developer') chosenPortal = 'developer';
      } catch {
        // ignore
      }
      const isDevEmail = u.email === PLATFORM_ADMIN_EMAIL;
      if (chosenPortal === 'developer' && !isDevEmail) {
        setPortalError(
          'Akses ditolak. Akun ini bukan akun Developer PV2. Silakan masuk melalui tab Owner / Kasir / Staf.',
        );
        try {
          sessionStorage.setItem(LOGIN_PORTAL_KEY, 'workspace');
        } catch {
          // ignore
        }
        setBypassEmailVerify(false);
        await signOut(auth);
        setAuthReady(true);
        return;
      }
      let isProvisionedEmployee = false;
      if (!u.emailVerified) {
        if (isDevEmail) {
          setBypassEmailVerify(false);
          setAuthReady(true);
          return;
        }
        try {
          const linkedIds = await lookupLinkedTenantIds({
            uid: u.uid,
            email: u.email || '',
            displayName: u.displayName || u.email?.split('@')[0] || 'Karyawan',
          });
          if (linkedIds.length === 0) {
            setBypassEmailVerify(false);
            setAuthReady(true);
            return;
          }
          isProvisionedEmployee = true;
          setBypassEmailVerify(true);
        } catch {
          setBypassEmailVerify(false);
          setAuthReady(true);
          return;
        }
      } else {
        setBypassEmailVerify(false);
      }
      setPortalError('');
      try {
        let prof = await getOrCreateUserProfile(
          u.uid,
          u.email || '',
          u.displayName || u.email?.split('@')[0] || 'Pengguna PV2',
        );
        // Automatically claim any pending company invites for verified cashiers/staff so they enter directly
        if (!isDevEmail && u.emailVerified && u.email) {
          const claimed = await autoClaimPendingInvites({
            uid: u.uid,
            email: u.email,
            displayName: prof.displayName || u.displayName || u.email.split('@')[0],
          });
          if (claimed.length > 0) {
            prof = await getOrCreateUserProfile(
              u.uid,
              u.email,
              prof.displayName,
            );
          }
        }
        setProfile(prof);
        const list = await loadUserTenants(prof, isDevEmail && u.emailVerified);
        setTenants(list);
        if (isDevEmail && (chosenPortal === 'developer' || list.length === 0)) {
          setActiveTenant(list[0] || null);
          setDeveloperConsoleMode(true);
        } else {
          const initial =
            list.find((t) => t.id === prof.defaultTenantId) || list[0] || null;
          setActiveTenant(initial);
          setDeveloperConsoleMode(false);
        }
      } catch (err) {
        if (isProvisionedEmployee) {
          setBypassEmailVerify(false);
        }
        setAppError(err instanceof Error ? err.message : 'Gagal memuat profil pengguna.');
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const currentMember: TenantMember | null = useMemo(() => {
    if (!user) return null;
    const found = workspace.members.find((m) => m.uid === user.uid);
    if (found) return found;
    if (activeTenant && (activeTenant.ownerUid === user.uid || isPlatformAdmin)) {
      return {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email?.split('@')[0] || 'Owner',
        roleId: 'owner',
        roleName: isPlatformAdmin && activeTenant.ownerUid !== user.uid ? 'Platform Admin' : 'Owner',
        branchScope: 'all',
        branchIds: [],
        status: 'active',
        createdAt: activeTenant.createdAt,
        updatedAt: activeTenant.updatedAt,
      };
    }
    return null;
  }, [user, workspace.members, activeTenant, isPlatformAdmin]);

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenant || !user) return;
    setLoadingWorkspace(true);
    try {
      const [latestTenant, data] = await Promise.all([
        getTenantById(activeTenant.id),
        loadTenantWorkspace(activeTenant.id, currentMember, isPlatformAdmin),
      ]);
      if (latestTenant) {
        setActiveTenant(latestTenant);
        setTenants((prev) => prev.map((t) => (t.id === latestTenant.id ? latestTenant : t)));
      }
      setWorkspace(data);
    } catch (err) {
      setAppError(err instanceof Error ? err.message : 'Gagal memuat data ruang kerja.');
    } finally {
      setLoadingWorkspace(false);
    }
  }, [activeTenant, user, currentMember, isPlatformAdmin]);

  useEffect(() => {
    if (!activeTenant || !user || (!user.emailVerified && !bypassEmailVerify) || developerConsoleMode) return;
    refreshWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTenant?.id, user?.uid, bypassEmailVerify, developerConsoleMode]);

  useEffect(() => {
    if (autoRoutedCashier || !currentMember || workspace.roles.length === 0) return;
    if (currentMember.roleId === 'cashier') {
      setActiveModule('pos');
      setAutoRoutedCashier(true);
    }
  }, [autoRoutedCashier, currentMember, workspace.roles.length]);

  const refreshTenantsList = useCallback(async () => {
    if (!profile) return;
    const list = await loadUserTenants(profile, isPlatformAdmin);
    setTenants(list);
    if (activeTenant) {
      const updated = list.find((t) => t.id === activeTenant.id);
      if (updated) setActiveTenant(updated);
    }
  }, [profile, isPlatformAdmin, activeTenant]);

  const allowedNavItems = useMemo(
    () =>
      NAV_ITEMS.filter((item) =>
        hasPermission(currentMember, workspace.roles, item.key, 'view', isPlatformAdmin),
      ),
    [currentMember, workspace.roles, isPlatformAdmin],
  );

  const unreadNotifications = useMemo(() => {
    if (!user) return [];
    return workspace.notifications.filter((n) => !n.readByUids.includes(user.uid));
  }, [workspace.notifications, user]);

  const handleMarkNotifsRead = async () => {
    if (!activeTenant || !user) return;
    for (const n of unreadNotifications) {
      const next = Array.from(new Set([...n.readByUids, user.uid])).slice(0, 50);
      await updateTenantDoc(activeTenant.id, 'notifications', n.id, { readByUids: next });
    }
    await refreshWorkspace();
  };

  const handleSeedStarter = async () => {
    if (!activeTenant || !currentMember) return;
    setSeeding(true);
    try {
      const br = workspace.branches[0];
      await seedStarterCatalog(
        activeTenant.id,
        br?.id || 'br_main',
        br?.name || 'Cabang Pusat',
        { uid: currentMember.uid, name: currentMember.displayName, role: currentMember.roleName },
      );
      await refreshWorkspace();
    } finally {
      setSeeding(false);
    }
  };

  const handleTenantCreated = async (tenant: Tenant) => {
    setTenants((prev) => [tenant, ...prev]);
    setActiveTenant(tenant);
    setDeveloperConsoleMode(false);
    setCreatingTenant(false);
    setActiveModule('dashboard');
    setActiveBranchId('all');
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#eef5ff] dark:bg-[#061124] flex items-center justify-center">
        <div className="text-center space-y-3">
          {isSafeImageUrl(appBranding.appLogoUrl) ? (
            <div className="w-12 h-12 rounded-2xl bg-white border border-[#dcebff] dark:border-sky-900/50 shadow-[0_8px_20px_rgba(0,122,255,0.12)] overflow-hidden flex items-center justify-center mx-auto">
              <img
                src={appBranding.appLogoUrl}
                alt={`Logo ${appBranding.appName}`}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#007aff] to-[#005ecb] shadow-[0_8px_20px_rgba(0,122,255,0.28)] flex items-center justify-center font-bold text-xs text-white mx-auto">
              {appBranding.badgeText.slice(0, 4)}
            </div>
          )}
          <p className="text-xs font-medium text-[#2b528c] dark:text-sky-300/80">
            Memuat ruang kerja {appBranding.appName}...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        externalError={portalError}
        initialPortal={portalError ? 'workspace' : 'workspace'}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((v) => !v)}
        appBranding={appBranding}
      />
    );
  }

  if (!user.emailVerified && !bypassEmailVerify) {
    return (
      <div className="min-h-screen bg-[#eef5ff] dark:bg-[#061124] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#0c1a33] border border-[#dcebff] dark:border-sky-900/50 rounded-3xl shadow-[0_18px_45px_rgba(14,76,165,0.1)] p-8 space-y-4">
          <h1 className="text-lg font-bold text-[#0b2545] dark:text-white">
            Verifikasi email Anda
          </h1>
          <p className="text-sm text-[#4a6a97] dark:text-slate-400">
            Demi keamanan isolasi data multi-tenant, mohon verifikasi tautan yang kami kirimkan ke <span className="font-semibold text-[#0b2545] dark:text-white">{user.email}</span> lalu muat ulang halaman ini.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={async () => {
                await sendEmailVerification(user);
              }}
              className="px-4 py-2 rounded-full bg-[#007aff] hover:bg-[#0066d6] text-white text-xs font-semibold shadow-[0_6px_16px_rgba(0,122,255,0.25)] transition-colors"
            >
              Kirim Ulang Verifikasi
            </button>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-full border border-[#dcebff] dark:border-sky-900/50 bg-[#f6faff] dark:bg-[#081529] text-[#1e3d6b] dark:text-slate-200 text-xs font-semibold hover:bg-[#e8f2ff] transition-colors"
            >
              Sudah Verifikasi, Muat Ulang
            </button>
            <button onClick={handleSignOut} className="px-4 py-2 text-xs font-medium text-rose-600 hover:underline">
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isPlatformAdmin && developerConsoleMode && !creatingTenant) {
    return (
      <PlatformAdminModule
        standalone
        developerEmail={user.email || undefined}
        allTenants={tenants}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((v) => !v)}
        appBranding={appBranding}
        onBrandingUpdated={(cfg) => setAppBranding(cfg)}
        onCreateTenant={() => setCreatingTenant(true)}
        onRefreshTenants={refreshTenantsList}
        onSignOut={handleSignOut}
        onSwitchTenant={(t) => {
          setActiveTenant(t);
          setDeveloperConsoleMode(false);
          setActiveBranchId('all');
          setActiveModule('dashboard');
        }}
      />
    );
  }

  if ((creatingTenant && isPlatformAdmin) || !activeTenant) {
    return (
      <OnboardingView
        user={{
          uid: user.uid,
          email: user.email || '',
          displayName: profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Pemilik',
        }}
        canCreateTenant={isPlatformAdmin}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((v) => !v)}
        appBranding={appBranding}
        onCreated={handleTenantCreated}
        onCancel={activeTenant || (isPlatformAdmin && developerConsoleMode) ? () => setCreatingTenant(false) : undefined}
        onSignOut={handleSignOut}
      />
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.key === activeModule);

  const sidebarContent = (
    <div className="relative flex flex-col h-full bg-[#f7fbff] dark:bg-[#081529] text-[#0b2545] dark:text-slate-200 border-r border-[#dcebff] dark:border-sky-900/50 select-none overflow-hidden">
      {/* Subtle decorative pastel wave & potted plant accent matching reference */}
      <div className="pointer-events-none absolute bottom-12 left-0 right-0 h-44 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-10 bottom-0 w-44 h-44 rounded-full bg-[#dceeff]/75 dark:bg-sky-600/10" />
        <div className="absolute left-16 -bottom-10 w-36 h-36 rounded-full bg-[#eaf4ff]/90 dark:bg-blue-500/10" />
        <svg
          viewBox="0 0 110 110"
          className="absolute bottom-4 right-5 w-20 h-20 opacity-90 dark:opacity-20"
          fill="none"
        >
          <path d="M40 104 L45 72 H65 L70 104 Z" fill="#dbeafe" />
          <path d="M55 72 C55 54 54 38 55 18" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" />
          <path d="M55 58 C40 52 28 38 22 24 C36 26 48 36 55 58 Z" fill="#22c55e" />
          <path d="M55 54 C70 48 82 36 88 22 C74 24 62 34 55 54 Z" fill="#4ade80" />
          <path d="M55 38 C46 28 42 14 44 4 C52 12 56 24 55 38 Z" fill="#16a34a" />
        </svg>
      </div>

      {/* Brand Lockup */}
      <div className="relative z-10 h-16 px-3 lg:px-5 flex items-center justify-between border-b border-[#e5f0ff] dark:border-sky-900/40 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs text-white shrink-0 overflow-hidden shadow-[0_6px_16px_rgba(14,76,160,0.12)] border border-[#dcebff] dark:border-sky-800/50"
            style={{
              backgroundColor: isSafeImageUrl(activeTenant.logoUrl)
                ? '#FFFFFF'
                : activeTenant.brandColor || '#007AFF',
            }}
          >
            {isSafeImageUrl(activeTenant.logoUrl) ? (
              <img
                src={activeTenant.logoUrl}
                alt={`Logo ${activeTenant.name}`}
                className="w-full h-full object-contain"
              />
            ) : (
              activeTenant.name.slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#0b2545] dark:text-white truncate">{activeTenant.name}</p>
            <p className="text-[11px] font-medium text-[#3b72b5] dark:text-sky-400/90 truncate">{appBranding.appName}</p>
          </div>
        </div>
        <button
          className="md:hidden text-[#4c6b94] hover:text-[#0b2545] dark:text-slate-400 dark:hover:text-white"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Tenant Switcher */}
      <div className="relative z-10 px-3 py-3 border-b border-[#e5f0ff] dark:border-sky-900/40">
        <div className="flex items-center gap-1.5">
          <select
            value={activeTenant.id}
            onChange={(e) => {
              const next = tenants.find((t) => t.id === e.target.value);
              if (next) {
                setActiveTenant(next);
                setActiveBranchId('all');
                setActiveModule('dashboard');
              }
            }}
            className="flex-1 min-w-0 px-3 py-2 rounded-full bg-[#ebf4ff] dark:bg-[#0f2242] border border-[#d2e4ff] dark:border-sky-800/60 text-xs font-semibold text-[#0b2545] dark:text-slate-100 focus:outline-none focus:border-[#007aff]"
            aria-label="Pilih perusahaan"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id} className="bg-white dark:bg-slate-900 text-[#0b2545] dark:text-white">
                {t.name}
              </option>
            ))}
          </select>
          {isPlatformAdmin && (
            <button
              onClick={() => setCreatingTenant(true)}
              title="Tambah Perusahaan Baru"
              className="p-2 rounded-full bg-[#ebf4ff] dark:bg-[#0f2242] border border-[#d2e4ff] dark:border-sky-800/60 text-[#007aff] dark:text-sky-400 hover:bg-[#dcebff] dark:hover:bg-[#173059] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="relative z-10 flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {allowedNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.key;
          return (
            <button
              key={item.key}
              onClick={() => {
                triggerTaptic('selection');
                setActiveModule(item.key);
                setMobileMenuOpen(false);
              }}
              className={`taptic-btn-soft w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-[#007aff] to-[#1a8cff] text-white shadow-[0_8px_20px_rgba(0,122,255,0.28)]'
                  : 'text-[#2c4a73] dark:text-slate-400 hover:text-[#0b2545] dark:hover:text-white hover:bg-[#e8f2ff] dark:hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="relative z-10 m-3 p-3 rounded-2xl bg-white/90 dark:bg-[#0d1f3a] border border-[#dcebff] dark:border-sky-900/50 shadow-[0_6px_20px_rgba(14,76,160,0.06)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={user.photoURL || AVATAR_FALLBACK}
            alt={currentMember?.displayName || 'Profil'}
            referrerPolicy="no-referrer"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
            className="w-8 h-8 rounded-full object-cover shrink-0 border border-[#cfe3ff] dark:border-sky-700/50"
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#0b2545] dark:text-white truncate">
              {currentMember?.displayName || user.displayName}
            </p>
            <p className="text-[11px] text-[#4c6b94] dark:text-slate-400 truncate">{currentMember?.roleName}</p>
          </div>
        </div>
        <button
          onClick={() => {
            triggerTaptic('warning');
            handleSignOut();
          }}
          title="Keluar"
          className="taptic-btn p-1.5 rounded-lg text-[#4c6b94] dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-white/5 shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen flex bg-gradient-to-br from-[#f2f8ff] via-[#eaf3ff] to-[#dfeeff] dark:from-[#061124] dark:via-[#08152b] dark:to-[#050d1e] text-[#0b2545] dark:text-slate-100">
      {/* Subtle ambient curved pastel waves behind workspace content */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-32 left-[28%] w-[520px] h-[520px] rounded-full bg-white/55 dark:bg-blue-600/5 blur-2xl" />
        <div className="absolute top-[10%] -right-24 w-[460px] h-[460px] rounded-full bg-[#cfe6ff]/50 dark:bg-sky-500/5" />
        <div className="absolute -bottom-36 right-[18%] w-[420px] h-[420px] rounded-full bg-[#d8ecff]/60 dark:bg-blue-700/5" />
      </div>

      {/* Persistent Left Sidebar matching desktop layout across mobile, tablet & laptop */}
      <aside className="relative z-20 hidden md:block w-48 lg:w-64 shrink-0 sticky top-0 h-screen shadow-[4px_0_24px_rgba(14,76,160,0.04)]">
        {sidebarContent}
      </aside>

      {/* Compact Persistent Left Icon Menu on narrow mobile (<768px) */}
      <aside className="md:hidden w-14 shrink-0 sticky top-0 h-screen bg-[#f7fbff] dark:bg-[#081529] text-[#2c4a73] dark:text-slate-200 flex flex-col border-r border-[#dcebff] dark:border-sky-900/50 select-none z-20">
        <div className="h-16 flex items-center justify-center border-b border-[#e5f0ff] dark:border-sky-900/40 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            title="Buka menu lengkap"
            className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs text-white overflow-hidden shadow-sm border border-[#dcebff] dark:border-sky-800/50"
            style={{
              backgroundColor: isSafeImageUrl(activeTenant.logoUrl)
                ? '#FFFFFF'
                : activeTenant.brandColor || '#007AFF',
            }}
          >
            {isSafeImageUrl(activeTenant.logoUrl) ? (
              <img
                src={activeTenant.logoUrl}
                alt={`Logo ${activeTenant.name}`}
                className="w-full h-full object-contain"
              />
            ) : (
              activeTenant.name.slice(0, 2).toUpperCase()
            )}
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-1.5 py-3 space-y-1">
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  triggerTaptic('selection');
                  setActiveModule(item.key);
                }}
                title={item.label}
                aria-label={item.label}
                className={`taptic-btn w-full h-10 flex items-center justify-center rounded-xl ${
                  active
                    ? 'bg-gradient-to-r from-[#007aff] to-[#1a8cff] text-white shadow-[0_6px_14px_rgba(0,122,255,0.28)]'
                    : 'text-[#365580] dark:text-slate-400 hover:text-[#0b2545] dark:hover:text-white hover:bg-[#e8f2ff] dark:hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </button>
            );
          })}
        </nav>
        <div className="p-2 border-t border-[#e5f0ff] dark:border-sky-900/40 flex flex-col items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            title="Menu lengkap"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#365580] dark:text-slate-400 hover:text-[#0b2545] dark:hover:text-white hover:bg-[#e8f2ff] dark:hover:bg-white/5"
            aria-label="Perluas menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            title="Keluar"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#365580] dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-white/5"
            aria-label="Keluar"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Expandable Mobile Drawer when user wants full labels */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-[#0b2545]/35 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 max-w-[80vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 h-16 bg-[#f2f8ff]/80 dark:bg-[#081529]/85 backdrop-blur-md border-b border-[#dcebff]/80 dark:border-sky-900/40 px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#4c6b94] dark:text-slate-400 hidden sm:inline truncate">{activeTenant.slug}</span>
              <span className="text-[#b5d2f8] dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-bold text-[#0b2545] dark:text-white truncate">
                {activeNavMeta?.label || 'Dashboard'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isPlatformAdmin && (
              <button
                type="button"
                onClick={() => setDeveloperConsoleMode(true)}
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border border-[#c7e0ff] dark:border-blue-500/40 bg-white/80 dark:bg-blue-950/30 text-[#0066e0] dark:text-blue-300 hover:bg-white dark:hover:bg-blue-950/50 shadow-[0_2px_8px_rgba(14,76,160,0.06)]"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Konsol Developer
              </button>
            )}
            <select
              value={activeBranchId}
              onChange={(e) => setActiveBranchId(e.target.value)}
              className="hidden sm:block px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[#d2e4ff] dark:border-sky-800/60 bg-white/85 dark:bg-[#0d1f3a] text-[#0b2545] dark:text-slate-200 shadow-[0_2px_8px_rgba(14,76,160,0.05)] focus:outline-none focus:border-[#007aff]"
              aria-label="Filter cabang"
            >
              <option value="all">Semua Cabang</option>
              {workspace.branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                triggerTaptic('light');
                refreshWorkspace();
              }}
              disabled={loadingWorkspace}
              title="Segarkan data"
              className="taptic-btn p-2 rounded-full text-[#2c4a73] dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-4 h-4 ${loadingWorkspace ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !tapticOn;
                setTapticOn(next);
                setTapticEnabled(next);
                if (next) triggerTaptic('medium');
              }}
              title={tapticOn ? 'Taptic Engine Aktif (klik untuk matikan)' : 'Taptic Engine Nonaktif (klik untuk aktifkan)'}
              aria-label="Toggle Taptic Engine"
              className={`taptic-btn p-2 rounded-full ${
                tapticOn
                  ? 'text-[#007aff] dark:text-sky-400 bg-white/75 dark:bg-[#0d1f3a] border border-[#d2e4ff] dark:border-sky-800/60 shadow-[0_2px_8px_rgba(14,76,160,0.05)]'
                  : 'text-[#6c86ab] dark:text-slate-500 hover:bg-white/80 dark:hover:bg-slate-800'
              }`}
            >
              {tapticOn ? <Vibrate className="w-4 h-4" /> : <VibrateOff className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                onClick={() => {
                  triggerTaptic('selection');
                  setNotifOpen((v) => !v);
                }}
                title="Notifikasi dalam aplikasi"
                className="taptic-btn relative p-2 rounded-full text-[#2c4a73] dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#007aff] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                    {unreadNotifications.length}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white dark:bg-[#0c1a33] border border-[#dcebff] dark:border-sky-900/50 rounded-2xl shadow-[0_18px_45px_rgba(14,76,160,0.14)] overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-[#e8f2ff] dark:border-sky-900/40 flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0b2545] dark:text-white">Notifikasi Operasional</span>
                    {unreadNotifications.length > 0 && (
                      <button onClick={handleMarkNotifsRead} className="text-[11px] font-semibold text-[#007aff] dark:text-sky-400 hover:underline">
                        Tandai dibaca
                      </button>
                    )}
                  </div>
                  <ul className="max-h-72 overflow-y-auto divide-y divide-[#eef5ff] dark:divide-sky-900/40">
                    {workspace.notifications.length === 0 ? (
                      <li className="p-4 text-xs text-[#4c6b94] dark:text-slate-400 text-center">Tidak ada notifikasi.</li>
                    ) : (
                      workspace.notifications.slice(0, 10).map((n) => (
                        <li key={n.id} className="p-3.5 text-xs">
                          <p className="font-semibold text-[#0b2545] dark:text-white">{n.title}</p>
                          <p className="text-[#4c6b94] dark:text-slate-400 mt-0.5">{n.message}</p>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                triggerTaptic('selection');
                setDarkMode((v) => !v);
              }}
              title={darkMode ? 'Ubah ke Mode Siang' : 'Ubah ke Mode Malam'}
              className="taptic-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#d2e4ff] dark:border-sky-800/60 bg-white/85 dark:bg-[#0d1f3a] text-xs font-semibold text-[#0b2545] dark:text-slate-200 hover:bg-white dark:hover:bg-[#142d52] shadow-[0_2px_8px_rgba(14,76,160,0.05)] whitespace-nowrap shrink-0"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-[#007aff]" />}
              <span className="hidden sm:inline">{darkMode ? 'Siang' : 'Malam'}</span>
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {appError && (
            <div className="mb-5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {appError}
            </div>
          )}

          {activeModule === 'dashboard' && (
            <DashboardModule
              tenant={activeTenant}
              member={currentMember}
              branches={workspace.branches}
              products={workspace.products}
              sales={workspace.sales}
              cashShifts={workspace.cashShifts}
              customers={workspace.customers}
              accounts={workspace.accounts}
              journalEntries={workspace.journalEntries}
              stockMovements={workspace.stockMovements}
              activeBranchId={activeBranchId}
              onNavigate={setActiveModule}
              onSeedCatalog={handleSeedStarter}
              seeding={seeding}
            />
          )}

          {activeModule === 'pos' && currentMember && (
            <PosModule
              tenant={activeTenant}
              member={currentMember}
              branches={workspace.branches}
              activeBranchId={activeBranchId}
              categories={workspace.categories}
              products={workspace.products}
              sales={workspace.sales}
              cashShifts={workspace.cashShifts}
              customers={workspace.customers}
              accounts={workspace.accounts}
              canVoid={hasPermission(currentMember, workspace.roles, 'pos', 'approve', isPlatformAdmin)}
              onOpenSettings={
                hasPermission(currentMember, workspace.roles, 'settings', 'view', isPlatformAdmin)
                  ? () => setActiveModule('settings')
                  : undefined
              }
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'products' && currentMember && (
            <ProductsModule
              tenant={activeTenant}
              member={currentMember}
              branches={workspace.branches}
              activeBranchId={activeBranchId}
              categories={workspace.categories}
              products={workspace.products}
              canEdit={hasPermission(currentMember, workspace.roles, 'products', 'create', isPlatformAdmin)}
              canDelete={hasPermission(currentMember, workspace.roles, 'products', 'delete', isPlatformAdmin)}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'inventory' && currentMember && (
            <InventoryModule
              tenant={activeTenant}
              member={currentMember}
              branches={workspace.branches}
              activeBranchId={activeBranchId}
              products={workspace.products}
              stockMovements={workspace.stockMovements}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'purchasing' && currentMember && (
            <PurchasingModule
              tenant={activeTenant}
              member={currentMember}
              branches={workspace.branches}
              products={workspace.products}
              suppliers={workspace.suppliers}
              purchaseOrders={workspace.purchaseOrders}
              accounts={workspace.accounts}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'crm' && currentMember && (
            <CrmModule
              tenant={activeTenant}
              member={currentMember}
              customers={workspace.customers}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'accounting' && currentMember && (
            <AccountingModule
              tenant={activeTenant}
              member={currentMember}
              accounts={workspace.accounts}
              journalEntries={workspace.journalEntries}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'hrm' && currentMember && (
            <HrmModule
              tenant={activeTenant}
              member={currentMember}
              members={workspace.members}
              roles={workspace.roles}
              branches={workspace.branches}
              attendance={workspace.attendance}
              canManage={hasPermission(currentMember, workspace.roles, 'hrm', 'manage', isPlatformAdmin)}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'branches' && currentMember && (
            <BranchesModule
              tenant={activeTenant}
              member={currentMember}
              branches={workspace.branches}
              sales={workspace.sales}
              canManage={hasPermission(currentMember, workspace.roles, 'branches', 'manage', isPlatformAdmin)}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'bi' && (
            <BiModule
              tenant={activeTenant}
              branches={workspace.branches}
              products={workspace.products}
              sales={workspace.sales}
              customers={workspace.customers}
            />
          )}

          {activeModule === 'ai' && currentMember && (
            <AiAssistantModule
              tenant={activeTenant}
              member={currentMember}
              branches={workspace.branches}
              products={workspace.products}
              sales={workspace.sales}
              customers={workspace.customers}
              suppliers={workspace.suppliers}
              accounts={workspace.accounts}
              activeBranchId={activeBranchId}
            />
          )}

          {activeModule === 'settings' && currentMember && (
            <SettingsModule
              tenant={activeTenant}
              member={currentMember}
              invoices={workspace.invoices}
              backups={workspace.backups}
              auditLogs={workspace.auditLogs}
              products={workspace.products}
              sales={workspace.sales}
              isPlatformAdmin={isPlatformAdmin}
              onRefresh={refreshWorkspace}
            />
          )}

          {activeModule === 'platform' && isPlatformAdmin && (
            <PlatformAdminModule
              allTenants={tenants}
              appBranding={appBranding}
              onBrandingUpdated={(cfg) => setAppBranding(cfg)}
              onCreateTenant={() => setCreatingTenant(true)}
              onRefreshTenants={refreshTenantsList}
              onSwitchTenant={(t) => {
                setActiveTenant(t);
                setDeveloperConsoleMode(false);
                setActiveBranchId('all');
                setActiveModule('dashboard');
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RetailApp />
    </ErrorBoundary>
  );
}
