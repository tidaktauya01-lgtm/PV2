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
  X,
} from 'lucide-react';
import { auth, PLATFORM_ADMIN_EMAIL } from './lib/firebase';
import { hasPermission } from './lib/permissions';
import { isSafeImageUrl } from './lib/imageUpload';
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
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="text-center space-y-3">
          {isSafeImageUrl(appBranding.appLogoUrl) ? (
            <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center mx-auto">
              <img
                src={appBranding.appLogoUrl}
                alt={`Logo ${appBranding.appName}`}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-600 to-blue-700 flex items-center justify-center font-bold text-xs text-white mx-auto">
              {appBranding.badgeText.slice(0, 4)}
            </div>
          )}
          <p className="text-xs text-slate-500">Memuat ruang kerja {appBranding.appName}...</p>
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
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-4">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
            Verifikasi email Anda
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Demi keamanan isolasi data multi-tenant, mohon verifikasi tautan yang kami kirimkan ke <span className="font-medium text-slate-900 dark:text-white">{user.email}</span> lalu muat ulang halaman ini.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={async () => {
                await sendEmailVerification(user);
              }}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium"
            >
              Kirim Ulang Verifikasi
            </button>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Sudah Verifikasi, Muat Ulang
            </button>
            <button onClick={handleSignOut} className="px-4 py-2 text-xs text-rose-600 hover:underline">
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
    <div className="flex flex-col h-full bg-[#0B1120] text-slate-200 select-none">
      {/* Brand Lockup */}
      <div className="h-16 px-3 lg:px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs text-white shrink-0 overflow-hidden"
            style={{
              backgroundColor: isSafeImageUrl(activeTenant.logoUrl)
                ? '#FFFFFF'
                : activeTenant.brandColor || '#2563EB',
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
            <p className="text-sm font-semibold text-white truncate">{activeTenant.name}</p>
            <p className="text-[11px] text-slate-400 truncate">{appBranding.appName}</p>
          </div>
        </div>
        <button
          className="md:hidden text-slate-400 hover:text-white"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Tenant Switcher */}
      <div className="px-3 py-3 border-b border-white/10">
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
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            aria-label="Pilih perusahaan"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id} className="bg-slate-900 text-white">
                {t.name}
              </option>
            ))}
          </select>
          {isPlatformAdmin && (
            <button
              onClick={() => setCreatingTenant(true)}
              title="Tambah Perusahaan Baru"
              className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 hover:text-white hover:bg-white/10 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {allowedNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.key;
          return (
            <button
              key={item.key}
              onClick={() => {
                setActiveModule(item.key);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-4 border-t border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={user.photoURL || AVATAR_FALLBACK}
            alt={currentMember?.displayName || 'Profil'}
            referrerPolicy="no-referrer"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
            className="w-8 h-8 rounded-full object-cover shrink-0 border border-white/15"
          />
          <div className="min-w-0">
            <p className="text-xs font-medium text-white truncate">
              {currentMember?.displayName || user.displayName}
            </p>
            <p className="text-[11px] text-slate-400 truncate">{currentMember?.roleName}</p>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          title="Keluar"
          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-white/5 shrink-0"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Persistent Left Sidebar matching desktop layout across mobile, tablet & laptop */}
      <aside className="hidden md:block w-44 lg:w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Compact Persistent Left Icon Menu on narrow mobile (<768px) */}
      <aside className="md:hidden w-14 shrink-0 sticky top-0 h-screen bg-[#0B1120] text-slate-200 flex flex-col border-r border-white/10 select-none z-20">
        <div className="h-16 flex items-center justify-center border-b border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            title="Buka menu lengkap"
            className="w-9 h-9 rounded-lg flex items-center justify-center font-bold text-xs text-white overflow-hidden"
            style={{
              backgroundColor: isSafeImageUrl(activeTenant.logoUrl)
                ? '#FFFFFF'
                : activeTenant.brandColor || '#2563EB',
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
                onClick={() => setActiveModule(item.key)}
                title={item.label}
                aria-label={item.label}
                className={`w-full h-10 flex items-center justify-center rounded-lg transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
              </button>
            );
          })}
        </nav>
        <div className="p-2 border-t border-white/10 flex flex-col items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            title="Menu lengkap"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5"
            aria-label="Perluas menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            title="Keluar"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-white/5"
            aria-label="Keluar"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Expandable Mobile Drawer when user wants full labels */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 max-w-[80vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline truncate">{activeTenant.slug}</span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {activeNavMeta?.label || 'Dashboard'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isPlatformAdmin && (
              <button
                type="button"
                onClick={() => setDeveloperConsoleMode(true)}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-blue-500/40 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Konsol Developer
              </button>
            )}
            <select
              value={activeBranchId}
              onChange={(e) => setActiveBranchId(e.target.value)}
              className="hidden sm:block px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              aria-label="Filter cabang"
            >
              <option value="all">Semua Cabang</option>
              {workspace.branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>

            <button
              onClick={refreshWorkspace}
              disabled={loadingWorkspace}
              title="Segarkan data"
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-4 h-4 ${loadingWorkspace ? 'animate-spin' : ''}`} />
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                title="Notifikasi dalam aplikasi"
                className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded bg-blue-600 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadNotifications.length}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold">Notifikasi Operasional</span>
                    {unreadNotifications.length > 0 && (
                      <button onClick={handleMarkNotifsRead} className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline">
                        Tandai dibaca
                      </button>
                    )}
                  </div>
                  <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {workspace.notifications.length === 0 ? (
                      <li className="p-4 text-xs text-slate-500 text-center">Tidak ada notifikasi.</li>
                    ) : (
                      workspace.notifications.slice(0, 10).map((n) => (
                        <li key={n.id} className="p-3.5 text-xs">
                          <p className="font-medium text-slate-900 dark:text-white">{n.title}</p>
                          <p className="text-slate-500 dark:text-slate-400 mt-0.5">{n.message}</p>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              title={darkMode ? 'Ubah ke Mode Siang' : 'Ubah ke Mode Malam'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-600" />}
              <span className="hidden sm:inline">{darkMode ? 'Siang' : 'Malam'}</span>
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {appError && (
            <div className="mb-5 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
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
