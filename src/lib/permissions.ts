import { ModuleKey, PermissionAction, RoleDefinition, TenantMember } from '../types/retail';

export const ALL_MODULES: { key: ModuleKey; label: string; group: string }[] = [
  { key: 'dashboard', label: 'Dashboard', group: 'Utama' },
  { key: 'pos', label: 'Point of Sale', group: 'Operasional' },
  { key: 'products', label: 'Produk & Katalog', group: 'Operasional' },
  { key: 'inventory', label: 'Inventaris', group: 'Operasional' },
  { key: 'purchasing', label: 'Pembelian & Supplier', group: 'Operasional' },
  { key: 'crm', label: 'Pelanggan (CRM)', group: 'Relasi' },
  { key: 'accounting', label: 'Akuntansi & Keuangan', group: 'Keuangan' },
  { key: 'hrm', label: 'SDM & Hak Akses', group: 'Organisasi' },
  { key: 'branches', label: 'Cabang', group: 'Organisasi' },
  { key: 'bi', label: 'Analisis Bisnis', group: 'Wawasan' },
  { key: 'ai', label: 'AI Assistant', group: 'Wawasan' },
  { key: 'settings', label: 'Pengaturan & Billing', group: 'Sistem' },
  { key: 'platform', label: 'Konsol Platform PV2', group: 'Sistem' },
];

export const ALL_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'update',
  'delete',
  'approve',
  'export',
  'manage',
];

const FULL: PermissionAction[] = ['view', 'create', 'update', 'delete', 'approve', 'export', 'manage'];

export function buildDefaultRoles(now: string): RoleDefinition[] {
  return [
    {
      id: 'owner',
      name: 'Owner',
      description: 'Akses penuh ke seluruh modul bisnis, keuangan, cabang, dan sistem.',
      isSystem: true,
      permissions: {
        dashboard: FULL,
        pos: FULL,
        products: FULL,
        inventory: FULL,
        purchasing: FULL,
        crm: FULL,
        accounting: FULL,
        hrm: FULL,
        branches: FULL,
        bi: FULL,
        ai: FULL,
        settings: FULL,
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'super_admin',
      name: 'Super Admin',
      description: 'Mengelola operasional perusahaan, karyawan, dan konfigurasi.',
      isSystem: true,
      permissions: {
        dashboard: FULL,
        pos: FULL,
        products: FULL,
        inventory: FULL,
        purchasing: FULL,
        crm: FULL,
        accounting: ['view', 'create', 'update', 'approve', 'export'],
        hrm: FULL,
        branches: FULL,
        bi: ['view', 'export'],
        ai: ['view', 'create'],
        settings: ['view', 'update'],
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'manager',
      name: 'Manager',
      description: 'Mengelola operasional toko, stok, transaksi, dan tim cabang.',
      isSystem: true,
      permissions: {
        dashboard: ['view'],
        pos: ['view', 'create', 'update', 'approve', 'export'],
        products: ['view', 'create', 'update', 'export'],
        inventory: ['view', 'create', 'update', 'approve', 'export'],
        purchasing: ['view', 'create', 'update', 'approve'],
        crm: ['view', 'create', 'update', 'export'],
        accounting: ['view'],
        hrm: ['view', 'create', 'update'],
        branches: ['view'],
        bi: ['view', 'export'],
        ai: ['view', 'create'],
        settings: ['view'],
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'admin',
      name: 'Admin',
      description: 'Administrasi katalog, pelanggan, dan data transaksi harian.',
      isSystem: true,
      permissions: {
        dashboard: ['view'],
        pos: ['view', 'create'],
        products: ['view', 'create', 'update'],
        inventory: ['view', 'create', 'update'],
        purchasing: ['view', 'create'],
        crm: ['view', 'create', 'update'],
        accounting: ['view'],
        hrm: ['view'],
        branches: ['view'],
        bi: ['view'],
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cashier',
      name: 'Kasir',
      description: 'Akses Point of Sale, produk & katalog, stok inventaris, shift kasir, dan pelanggan.',
      isSystem: true,
      permissions: {
        dashboard: ['view'],
        pos: ['view', 'create'],
        products: ['view', 'create', 'update', 'export'],
        inventory: ['view', 'create', 'update', 'export'],
        crm: ['view', 'create'],
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'warehouse',
      name: 'Staff Gudang',
      description: 'Pengelolaan stok, transfer cabang, penerimaan barang, dan stock opname.',
      isSystem: true,
      permissions: {
        dashboard: ['view'],
        products: ['view', 'create', 'update'],
        inventory: ['view', 'create', 'update', 'export'],
        purchasing: ['view', 'create', 'update'],
        branches: ['view'],
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'finance',
      name: 'Staff Keuangan',
      description: 'Akuntansi, jurnal umum, laporan keuangan, utang, dan piutang.',
      isSystem: true,
      permissions: {
        dashboard: ['view'],
        accounting: FULL,
        purchasing: ['view', 'update', 'approve'],
        crm: ['view', 'update'],
        bi: ['view', 'export'],
        ai: ['view', 'create'],
      },
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function hasPermission(
  member: TenantMember | null,
  roles: RoleDefinition[],
  module: ModuleKey,
  action: PermissionAction = 'view',
  isPlatformAdmin = false,
): boolean {
  if (module === 'platform') return isPlatformAdmin;
  if (!member || member.status !== 'active') return false;
  if (member.roleId === 'owner' || member.roleId === 'super_admin') return true;
  if (
    member.roleId === 'cashier' &&
    (module === 'products' || module === 'inventory') &&
    ['view', 'create', 'update', 'export'].includes(action)
  ) {
    return true;
  }
  const role = roles.find((r) => r.id === member.roleId);
  if (!role) return false;
  const actions = role.permissions?.[module] || [];
  return actions.includes(action) || actions.includes('manage');
}

export function canAccessBranch(member: TenantMember | null, branchId: string): boolean {
  if (!member) return false;
  if (member.roleId === 'owner' || member.roleId === 'super_admin' || member.branchScope === 'all') {
    return true;
  }
  return member.branchIds.includes(branchId);
}

export function formatCurrency(amount: number, currency: 'IDR' | 'USD' | 'SGD' = 'IDR'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'IDR') {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(safe);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function emailToInviteId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 120);
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
