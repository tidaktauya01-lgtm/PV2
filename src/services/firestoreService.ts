import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildDefaultRoles, emailToInviteId, makeId, slugify } from '../lib/permissions';
import { getPlanOption } from '../lib/plans';
import {
  Account,
  Attendance,
  AuditLog,
  BackupRecord,
  Branch,
  CashShift,
  Category,
  Customer,
  Invoice,
  JournalEntry,
  JournalLine,
  MemberInvite,
  NotificationItem,
  PlanId,
  PlatformBillingConfig,
  PlatformBrandingConfig,
  Product,
  PurchaseOrder,
  RoleDefinition,
  Sale,
  StockMovement,
  Supplier,
  Tenant,
  TenantMember,
  UserInviteIndexItem,
  UserProfile,
} from '../types/retail';

export const DEFAULT_ACCOUNTS_TEMPLATE: { id: string; code: string; name: string; type: Account['type'] }[] = [
  { id: 'acc_1101', code: '1101', name: 'Kas Laci / Tunai', type: 'asset' },
  { id: 'acc_1102', code: '1102', name: 'Kas Bank & Non-Tunai', type: 'asset' },
  { id: 'acc_1201', code: '1201', name: 'Persediaan Barang Dagang', type: 'asset' },
  { id: 'acc_1301', code: '1301', name: 'Piutang Pelanggan', type: 'asset' },
  { id: 'acc_2101', code: '2101', name: 'Utang Usaha Supplier', type: 'liability' },
  { id: 'acc_3101', code: '3101', name: 'Modal Disetor', type: 'equity' },
  { id: 'acc_4101', code: '4101', name: 'Pendapatan Penjualan', type: 'revenue' },
  { id: 'acc_5101', code: '5101', name: 'Harga Pokok Penjualan (HPP)', type: 'expense' },
  { id: 'acc_6101', code: '6101', name: 'Beban Operasional', type: 'expense' },
];

export const DEFAULT_ENABLED_MODULES = [
  'dashboard',
  'pos',
  'products',
  'inventory',
  'purchasing',
  'crm',
  'accounting',
  'hrm',
  'branches',
  'bi',
  'ai',
  'settings',
];

export async function getOrCreateUserProfile(
  uid: string,
  email: string,
  displayName: string,
): Promise<UserProfile> {
  const path = `userProfiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'userProfiles', uid));
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const now = new Date().toISOString();
    const profile: UserProfile = {
      uid,
      email,
      displayName: displayName || email.split('@')[0] || 'Pengguna PV2',
      tenantIds: [],
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'userProfiles', uid), profile);
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserTenants(profile: UserProfile, isPlatformAdmin: boolean): Promise<Tenant[]> {
  try {
    if (isPlatformAdmin) {
      const q = query(collection(db, 'tenants'), limit(50));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Tenant);
    }
    if (!profile.tenantIds.length) return [];
    const results: Tenant[] = [];
    for (const tid of profile.tenantIds.slice(0, 10)) {
      const tSnap = await getDoc(doc(db, 'tenants', tid));
      if (tSnap.exists()) {
        results.push(tSnap.data() as Tenant);
      }
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tenants');
  }
}

export interface CreateTenantInput {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  companyName: string;
  slug: string;
  industry: string;
  phone: string;
  address: string;
  brandColor: string;
  currency: 'IDR' | 'USD' | 'SGD';
  taxRate: number;
  planId: PlanId;
  mainBranchName: string;
}

export async function createTenantAtomic(input: CreateTenantInput): Promise<Tenant> {
  const cleanSlug = slugify(input.slug || input.companyName);
  if (cleanSlug.length < 2) {
    throw new Error('Slug perusahaan minimal 2 karakter huruf/angka.');
  }

  // Check slug availability
  const slugRef = doc(db, 'tenantSlugs', cleanSlug);
  const existingSlug = await getDoc(slugRef);
  if (existingSlug.exists()) {
    throw new Error(`Slug "${cleanSlug}" sudah digunakan perusahaan lain. Silakan pilih nama lain.`);
  }

  const now = new Date().toISOString();
  const tenantId = makeId('tnt');
  const mainBranchId = 'br_main';

  const tenant: Tenant = {
    id: tenantId,
    name: input.companyName.trim(),
    slug: cleanSlug,
    subdomain: `${cleanSlug}.pv2.com`,
    customDomain: '',
    logoUrl: '',
    brandColor: /^#[0-9a-fA-F]{6}$/.test(input.brandColor) ? input.brandColor : '#2563EB',
    industry: input.industry.trim() || 'Retail Umum',
    email: input.ownerEmail,
    phone: input.phone.trim(),
    address: input.address.trim(),
    currency: input.currency,
    taxRate: Number(input.taxRate) || 0,
    receiptFooter: 'Terima kasih telah berbelanja bersama kami.',
    planId: input.planId,
    subscriptionStatus: input.planId === 'trial' ? 'trialing' : 'active',
    enabledModules: DEFAULT_ENABLED_MODULES,
    ownerUid: input.ownerUid,
    createdAt: now,
    updatedAt: now,
  };

  const ownerMember: TenantMember = {
    uid: input.ownerUid,
    email: input.ownerEmail,
    displayName: input.ownerName || input.ownerEmail.split('@')[0],
    roleId: 'owner',
    roleName: 'Owner',
    division: 'Eksekutif',
    jobTitle: 'Pemilik Perusahaan',
    branchScope: 'all',
    branchIds: [],
    status: 'active',
    salary: 0,
    createdAt: now,
    updatedAt: now,
  };

  const mainBranch: Branch = {
    id: mainBranchId,
    code: 'CBG-01',
    name: input.mainBranchName.trim() || 'Cabang Pusat',
    address: input.address.trim(),
    phone: input.phone.trim(),
    managerName: input.ownerName,
    status: 'active',
    isMain: true,
    createdAt: now,
    updatedAt: now,
  };

  const selectedPlan = getPlanOption(input.planId);
  const invoice: Invoice = {
    id: makeId('inv'),
    invoiceNo: `PV2-${cleanSlug.toUpperCase().slice(0, 6)}-001`,
    planId: input.planId,
    periodLabel: input.planId === 'trial' ? 'Trial 14 Hari' : 'Langganan 1 Tahun',
    amount: selectedPlan.annualPrice,
    setupFee: input.planId === 'trial' ? 0 : 500000,
    status: input.planId === 'trial' ? 'paid' : 'pending',
    dueDate: new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10),
    createdAt: now,
  };

  try {
    // Batch 1: Core tenant identity, slug index, owner membership, main branch, and user profile index
    const coreBatch = writeBatch(db);
    coreBatch.set(doc(db, 'tenants', tenantId), tenant);
    coreBatch.set(slugRef, { slug: cleanSlug, tenantId, ownerUid: input.ownerUid, createdAt: now });
    coreBatch.set(doc(db, 'tenants', tenantId, 'members', input.ownerUid), ownerMember);
    coreBatch.set(doc(db, 'tenants', tenantId, 'branches', mainBranchId), mainBranch);

    const profRef = doc(db, 'userProfiles', input.ownerUid);
    const profSnap = await getDoc(profRef);
    const existingIds = profSnap.exists() ? ((profSnap.data() as UserProfile).tenantIds || []) : [];
    const nextIds = Array.from(new Set([tenantId, ...existingIds])).slice(0, 20);
    if (profSnap.exists()) {
      coreBatch.update(profRef, {
        displayName: ownerMember.displayName,
        defaultTenantId: tenantId,
        tenantIds: nextIds,
        updatedAt: now,
      });
    } else {
      coreBatch.set(profRef, {
        uid: input.ownerUid,
        email: input.ownerEmail,
        displayName: ownerMember.displayName,
        defaultTenantId: tenantId,
        tenantIds: nextIds,
        createdAt: now,
        updatedAt: now,
      } satisfies UserProfile);
    }

    await coreBatch.commit();

    // Batch 2: Default RBAC roles (owner membership is now committed and active)
    const rolesBatch = writeBatch(db);
    for (const r of buildDefaultRoles(now)) {
      rolesBatch.set(doc(db, 'tenants', tenantId, 'roles', r.id), r);
    }
    await rolesBatch.commit();

    // Batch 3: Default Chart of Accounts, initial invoice, welcome notification, and audit log
    const setupBatch = writeBatch(db);
    for (const acc of DEFAULT_ACCOUNTS_TEMPLATE) {
      const account: Account = {
        ...acc,
        balance: 0,
        isSystem: true,
        createdAt: now,
        updatedAt: now,
      };
      setupBatch.set(doc(db, 'tenants', tenantId, 'accounts', acc.id), account);
    }

    setupBatch.set(doc(db, 'tenants', tenantId, 'invoices', invoice.id), invoice);

    const welcomeNotif: NotificationItem = {
      id: makeId('ntf'),
      title: 'Ruang kerja perusahaan aktif',
      message: `${tenant.name} berhasil disiapkan dengan isolasi data multi-tenant, RBAC, cabang pusat, dan bagan akun standar.`,
      type: 'success',
      module: 'dashboard',
      targetRoles: ['owner', 'super_admin', 'manager'],
      readByUids: [],
      createdAt: now,
    };
    setupBatch.set(doc(db, 'tenants', tenantId, 'notifications', welcomeNotif.id), welcomeNotif);

    const audit: AuditLog = {
      id: makeId('aud'),
      actorUid: input.ownerUid,
      actorName: ownerMember.displayName,
      actorRole: 'Owner',
      action: 'TENANT_CREATED',
      module: 'settings',
      entityId: tenantId,
      summary: `Mendaftarkan perusahaan ${tenant.name} (slug: ${cleanSlug}) dengan paket ${input.planId}.`,
      createdAt: now,
    };
    setupBatch.set(doc(db, 'tenants', tenantId, 'auditLogs', audit.id), audit);

    await setupBatch.commit();
    return tenant;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}`);
  }
}

export interface TenantWorkspaceData {
  members: TenantMember[];
  roles: RoleDefinition[];
  branches: Branch[];
  categories: Category[];
  products: Product[];
  stockMovements: StockMovement[];
  sales: Sale[];
  cashShifts: CashShift[];
  customers: Customer[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  accounts: Account[];
  journalEntries: JournalEntry[];
  attendance: Attendance[];
  auditLogs: AuditLog[];
  notifications: NotificationItem[];
  invoices: Invoice[];
  backups: BackupRecord[];
}

export async function loadTenantWorkspace(
  tenantId: string,
  member: TenantMember | null,
  isPlatformAdmin: boolean,
): Promise<TenantWorkspaceData> {
  const safeGet = async <T,>(sub: string, maxRows = 100, orderField?: string): Promise<T[]> => {
    const colRef = collection(db, 'tenants', tenantId, sub);
    try {
      const q = orderField
        ? query(colRef, orderBy(orderField, 'desc'), limit(maxRows))
        : query(colRef, limit(maxRows));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as T);
    } catch {
      // Fallback gracefully if restricted role lacks access to a subcollection (e.g. cashier reading auditLogs)
      return [];
    }
  };

  const canReadFinance =
    isPlatformAdmin || ['owner', 'super_admin', 'manager', 'admin', 'finance'].includes(member?.roleId || '');
  const canReadAdmin =
    isPlatformAdmin || ['owner', 'super_admin'].includes(member?.roleId || '');
  const canReadAudit =
    isPlatformAdmin || ['owner', 'super_admin', 'manager', 'admin'].includes(member?.roleId || '');

  const [
    members,
    roles,
    branches,
    categories,
    products,
    stockMovements,
    sales,
    cashShifts,
    customers,
    suppliers,
    purchaseOrders,
    accounts,
    journalEntries,
    attendance,
    auditLogs,
    notifications,
    invoices,
    backups,
  ] = await Promise.all([
    safeGet<TenantMember>('members', 50),
    safeGet<RoleDefinition>('roles', 30),
    safeGet<Branch>('branches', 30),
    safeGet<Category>('categories', 50),
    safeGet<Product>('products', 120),
    safeGet<StockMovement>('stockMovements', 100, 'createdAt'),
    safeGet<Sale>('sales', 100, 'createdAt'),
    safeGet<CashShift>('cashShifts', 40, 'openedAt'),
    safeGet<Customer>('customers', 80),
    safeGet<Supplier>('suppliers', 60),
    safeGet<PurchaseOrder>('purchaseOrders', 60, 'createdAt'),
    safeGet<Account>('accounts', 50),
    canReadFinance ? safeGet<JournalEntry>('journalEntries', 80, 'createdAt') : Promise.resolve([]),
    safeGet<Attendance>('attendance', 80, 'createdAt'),
    canReadAudit ? safeGet<AuditLog>('auditLogs', 80, 'createdAt') : Promise.resolve([]),
    safeGet<NotificationItem>('notifications', 40, 'createdAt'),
    canReadAdmin ? safeGet<Invoice>('invoices', 30, 'createdAt') : Promise.resolve([]),
    canReadAdmin ? safeGet<BackupRecord>('backups', 20, 'createdAt') : Promise.resolve([]),
  ]);

  return {
    members,
    roles,
    branches,
    categories,
    products,
    stockMovements,
    sales,
    cashShifts,
    customers,
    suppliers,
    purchaseOrders,
    accounts,
    journalEntries,
    attendance,
    auditLogs,
    notifications,
    invoices,
    backups,
  };
}

export async function logAudit(
  tenantId: string,
  actor: { uid: string; name: string; role: string },
  action: string,
  module: string,
  summary: string,
  entityId?: string,
): Promise<void> {
  const id = makeId('aud');
  const entry: AuditLog = {
    id,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action,
    module,
    ...(entityId ? { entityId } : {}),
    summary: summary.slice(0, 390),
    createdAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'auditLogs', id), entry);
  } catch (err) {
    console.warn('Audit log skipped:', err);
  }
}

export async function upsertTenantDoc<T extends { id: string }>(
  tenantId: string,
  subcollection: string,
  data: T,
): Promise<void> {
  const path = `tenants/${tenantId}/${subcollection}/${data.id}`;
  try {
    await setDoc(doc(db, 'tenants', tenantId, subcollection, data.id), data);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateTenantDoc(
  tenantId: string,
  subcollection: string,
  docId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const path = `tenants/${tenantId}/${subcollection}/${docId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId, subcollection, docId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTenantDoc(
  tenantId: string,
  subcollection: string,
  docId: string,
): Promise<void> {
  const path = `tenants/${tenantId}/${subcollection}/${docId}`;
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, subcollection, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateTenantSettings(
  tenantId: string,
  patch: Partial<Tenant>,
): Promise<void> {
  const path = `tenants/${tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getTenantById(tenantId: string): Promise<Tenant | null> {
  try {
    const snap = await getDoc(doc(db, 'tenants', tenantId));
    return snap.exists() ? (snap.data() as Tenant) : null;
  } catch {
    return null;
  }
}

export async function completePosCheckout(params: {
  tenantId: string;
  sale: Sale;
  products: Product[];
  actor: { uid: string; name: string; role: string };
  activeShift: CashShift | null;
  customer: Customer | null;
  accounts: Account[];
}): Promise<void> {
  const { tenantId, sale, products, actor, activeShift, customer, accounts } = params;
  const now = new Date().toISOString();
  const batch = writeBatch(db);

  try {
    batch.set(doc(db, 'tenants', tenantId, 'sales', sale.id), sale);

    let totalCogs = 0;
    for (const item of sale.items) {
      const prod = products.find((p) => p.id === item.productId);
      if (!prod) continue;
      totalCogs += (prod.costPrice || 0) * item.qty;
      const before = prod.branchStock?.[sale.branchId] ?? 0;
      const after = Math.max(0, before - item.qty);
      const nextBranchStock = { ...prod.branchStock, [sale.branchId]: after };
      const nextTotal = Object.values(nextBranchStock).reduce((a, b) => a + b, 0);

      batch.update(doc(db, 'tenants', tenantId, 'products', prod.id), {
        branchStock: nextBranchStock,
        totalStock: nextTotal,
        updatedAt: now,
      });

      const mv: StockMovement = {
        id: makeId('mov'),
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        branchId: sale.branchId,
        branchName: sale.branchName || '',
        type: 'sale',
        qtyChange: -item.qty,
        stockBefore: before,
        stockAfter: after,
        referenceId: sale.id,
        note: `Penjualan POS ${sale.invoiceNo}`,
        createdByUid: actor.uid,
        createdByName: actor.name,
        createdAt: now,
      };
      batch.set(doc(db, 'tenants', tenantId, 'stockMovements', mv.id), mv);

      if (after <= prod.minStock) {
        const notif: NotificationItem = {
          id: makeId('ntf'),
          title: `Stok menipis: ${prod.name}`,
          message: `Sisa stok di ${sale.branchName || 'cabang'} tinggal ${after} ${prod.unit} (minimum ${prod.minStock}).`,
          type: 'warning',
          module: 'inventory',
          targetRoles: ['owner', 'super_admin', 'manager', 'warehouse'],
          readByUids: [],
          createdAt: now,
        };
        batch.set(doc(db, 'tenants', tenantId, 'notifications', notif.id), notif);
      }
    }

    // Update active cash shift
    if (activeShift && activeShift.status === 'open') {
      const cashAdd =
        sale.paymentMethod === 'cash'
          ? sale.totalAmount
          : sale.paymentMethod === 'split'
            ? sale.cashPortion || 0
            : 0;
      const nonCashAdd =
        sale.paymentMethod === 'credit'
          ? 0
          : sale.paymentMethod === 'split'
            ? sale.nonCashPortion || 0
            : sale.paymentMethod === 'cash'
              ? 0
              : sale.totalAmount;

      batch.update(doc(db, 'tenants', tenantId, 'cashShifts', activeShift.id), {
        cashSalesTotal: (activeShift.cashSalesTotal || 0) + cashAdd,
        nonCashSalesTotal: (activeShift.nonCashSalesTotal || 0) + nonCashAdd,
        transactionCount: (activeShift.transactionCount || 0) + 1,
      });
    }

    // Update CRM customer
    if (customer) {
      const earnedPoints = Math.floor(sale.totalAmount / 10000);
      const receivableAdd = sale.paymentStatus === 'paid' ? 0 : Math.max(0, sale.totalAmount - sale.paidAmount);
      batch.update(doc(db, 'tenants', tenantId, 'customers', customer.id), {
        loyaltyPoints: (customer.loyaltyPoints || 0) + earnedPoints,
        totalSpent: (customer.totalSpent || 0) + sale.totalAmount,
        receivableBalance: (customer.receivableBalance || 0) + receivableAdd,
        updatedAt: now,
      });
    }

    // Auto-post double-entry journal entry
    const revAcc = accounts.find((a) => a.code === '4101');
    const cashAcc = accounts.find((a) => a.code === '1101');
    const bankAcc = accounts.find((a) => a.code === '1102');
    const arAcc = accounts.find((a) => a.code === '1301');
    const invAcc = accounts.find((a) => a.code === '1201');
    const cogsAcc = accounts.find((a) => a.code === '5101');

    if (revAcc && cashAcc && bankAcc && arAcc) {
      const lines: JournalLine[] = [];
      const debitCash =
        sale.paymentMethod === 'cash'
          ? sale.totalAmount
          : sale.paymentMethod === 'split'
            ? sale.cashPortion || 0
            : 0;
      const debitBank =
        sale.paymentMethod === 'qris' || sale.paymentMethod === 'transfer' || sale.paymentMethod === 'card'
          ? sale.totalAmount
          : sale.paymentMethod === 'split'
            ? sale.nonCashPortion || 0
            : 0;
      const debitAr = Math.max(0, sale.totalAmount - debitCash - debitBank);

      if (debitCash > 0) {
        lines.push({ accountId: cashAcc.id, accountCode: cashAcc.code, accountName: cashAcc.name, debit: debitCash, credit: 0 });
        batch.update(doc(db, 'tenants', tenantId, 'accounts', cashAcc.id), { balance: cashAcc.balance + debitCash, updatedAt: now });
      }
      if (debitBank > 0) {
        lines.push({ accountId: bankAcc.id, accountCode: bankAcc.code, accountName: bankAcc.name, debit: debitBank, credit: 0 });
        batch.update(doc(db, 'tenants', tenantId, 'accounts', bankAcc.id), { balance: bankAcc.balance + debitBank, updatedAt: now });
      }
      if (debitAr > 0) {
        lines.push({ accountId: arAcc.id, accountCode: arAcc.code, accountName: arAcc.name, debit: debitAr, credit: 0 });
        batch.update(doc(db, 'tenants', tenantId, 'accounts', arAcc.id), { balance: arAcc.balance + debitAr, updatedAt: now });
      }
      lines.push({ accountId: revAcc.id, accountCode: revAcc.code, accountName: revAcc.name, debit: 0, credit: sale.totalAmount });
      batch.update(doc(db, 'tenants', tenantId, 'accounts', revAcc.id), { balance: revAcc.balance + sale.totalAmount, updatedAt: now });

      if (totalCogs > 0 && cogsAcc && invAcc) {
        lines.push({ accountId: cogsAcc.id, accountCode: cogsAcc.code, accountName: cogsAcc.name, debit: totalCogs, credit: 0 });
        lines.push({ accountId: invAcc.id, accountCode: invAcc.code, accountName: invAcc.name, debit: 0, credit: totalCogs });
        batch.update(doc(db, 'tenants', tenantId, 'accounts', cogsAcc.id), { balance: cogsAcc.balance + totalCogs, updatedAt: now });
        batch.update(doc(db, 'tenants', tenantId, 'accounts', invAcc.id), { balance: invAcc.balance - totalCogs, updatedAt: now });
      }

      const jeTotal = sale.totalAmount + (totalCogs > 0 && cogsAcc && invAcc ? totalCogs : 0);
      const je: JournalEntry = {
        id: makeId('je'),
        entryNo: `JE-${sale.invoiceNo}`,
        date: now.slice(0, 10),
        description: `Penjualan POS ${sale.invoiceNo} (${sale.branchName || 'Cabang'})`,
        source: 'pos',
        referenceId: sale.id,
        totalDebit: jeTotal,
        totalCredit: jeTotal,
        lines,
        createdByUid: actor.uid,
        createdByName: actor.name,
        createdAt: now,
      };
      batch.set(doc(db, 'tenants', tenantId, 'journalEntries', je.id), je);
    }

    await batch.commit();
    await logAudit(tenantId, actor, 'POS_SALE_CREATED', 'pos', `Transaksi ${sale.invoiceNo} sebesar ${sale.totalAmount} berhasil dicatat.`, sale.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/sales/${sale.id}`);
  }
}

export async function seedStarterCatalog(
  tenantId: string,
  branchId: string,
  branchName: string,
  actor: { uid: string; name: string; role: string },
): Promise<void> {
  const now = new Date().toISOString();
  const batch = writeBatch(db);

  const catBev: Category = { id: 'cat_kopi', name: 'Kopi & Minuman', description: 'Produk minuman siap seduh dan biji kopi', status: 'active', createdAt: now, updatedAt: now };
  const catAcc: Category = { id: 'cat_alat', name: 'Perlengkapan Retail', description: 'Aksesori & kebutuhan toko', status: 'active', createdAt: now, updatedAt: now };
  batch.set(doc(db, 'tenants', tenantId, 'categories', catBev.id), catBev);
  batch.set(doc(db, 'tenants', tenantId, 'categories', catAcc.id), catAcc);

  const starterProducts: Product[] = [
    {
      id: makeId('prd'),
      sku: 'PV2-KOP-01',
      barcode: '8991001001011',
      name: 'Arabica Gayo Roast 250g',
      categoryId: catBev.id,
      categoryName: catBev.name,
      unit: 'Pcs',
      variant: 'Medium Roast',
      costPrice: 52000,
      sellPrice: 89000,
      specialPrice: 82000,
      discountPercent: 0,
      minStock: 10,
      status: 'active',
      description: 'Biji kopi Arabica single origin Gayo sangrai medium.',
      imageUrl: '/src/assets/images/pv2_product_coffee_1798017652503.jpg',
      branchStock: { [branchId]: 42 },
      totalStock: 42,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: makeId('prd'),
      sku: 'PV2-KOP-02',
      barcode: '8991001001028',
      name: 'Dripper Keramik Matte V60',
      categoryId: catAcc.id,
      categoryName: catAcc.name,
      unit: 'Unit',
      variant: 'Obsidian',
      costPrice: 95000,
      sellPrice: 165000,
      discountPercent: 0,
      minStock: 5,
      status: 'active',
      description: 'Alat seduh pour-over keramik matte ukuran 02.',
      imageUrl: '/src/assets/images/pv2_product_coffee_1798017652503.jpg',
      branchStock: { [branchId]: 18 },
      totalStock: 18,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: makeId('prd'),
      sku: 'PV2-KOP-03',
      barcode: '8991001001035',
      name: 'House Blend Espresso 500g',
      categoryId: catBev.id,
      categoryName: catBev.name,
      unit: 'Pack',
      variant: 'Dark Roast',
      costPrice: 78000,
      sellPrice: 135000,
      discountPercent: 0,
      minStock: 12,
      status: 'active',
      description: 'Campuran Arabica dan Robusta seimbang untuk espresso.',
      branchStock: { [branchId]: 6 },
      totalStock: 6,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: makeId('prd'),
      sku: 'PV2-ALT-04',
      barcode: '8991001001042',
      name: 'Kertas Filter Pour-Over 100 Lembar',
      categoryId: catAcc.id,
      categoryName: catAcc.name,
      unit: 'Box',
      variant: 'Unbleached',
      costPrice: 21000,
      sellPrice: 38000,
      discountPercent: 0,
      minStock: 15,
      status: 'active',
      description: 'Kertas filter alami bebas pemutih ukuran 02.',
      branchStock: { [branchId]: 54 },
      totalStock: 54,
      createdAt: now,
      updatedAt: now,
    },
  ];

  for (const prod of starterProducts) {
    batch.set(doc(db, 'tenants', tenantId, 'products', prod.id), prod);
  }

  const customer: Customer = {
    id: makeId('cus'),
    code: 'PLG-001',
    name: 'Kopi Sudirman Partners',
    email: 'purchasing@kopisudirman.id',
    phone: '081299001122',
    address: 'Jl. Jend. Sudirman Kav. 21, Jakarta',
    segment: 'vip',
    discountPercent: 5,
    loyaltyPoints: 120,
    receivableBalance: 0,
    totalSpent: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  batch.set(doc(db, 'tenants', tenantId, 'customers', customer.id), customer);

  const supplier: Supplier = {
    id: makeId('sup'),
    code: 'SUP-001',
    name: 'PT Nusantara Roastery Supply',
    contactName: 'Hendra Wijaya',
    email: 'order@nusantararoastery.co.id',
    phone: '081122334455',
    address: 'Kawasan Industri Sentul, Bogor',
    payableBalance: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  batch.set(doc(db, 'tenants', tenantId, 'suppliers', supplier.id), supplier);

  const audit: AuditLog = {
    id: makeId('aud'),
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'STARTER_CATALOG_ADDED',
    module: 'products',
    summary: `Menambahkan 4 produk awal, 2 kategori, 1 pelanggan, dan 1 supplier di ${branchName}.`,
    createdAt: now,
  };
  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', audit.id), audit);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/products`);
  }
}

export async function lookupTenantBySlug(slug: string): Promise<string | null> {
  const clean = slugify(slug);
  if (!clean) return null;
  try {
    const snap = await getDoc(doc(db, 'tenantSlugs', clean));
    if (!snap.exists()) return null;
    return (snap.data() as { tenantId: string }).tenantId;
  } catch {
    return null;
  }
}

export async function inviteOrAddMember(
  tenantId: string,
  member: TenantMember,
  actor: { uid: string; name: string; role: string },
  tenantName?: string,
): Promise<void> {
  const path = `tenants/${tenantId}/members/${member.uid}`;
  try {
    const normalizedEmail = member.email.trim().toLowerCase();
    const cleanMember: TenantMember = {
      ...member,
      email: normalizedEmail,
    };
    const shouldCreateInvite =
      cleanMember.roleId !== 'owner' &&
      cleanMember.status === 'active' &&
      Boolean(normalizedEmail) &&
      cleanMember.uid.startsWith('emp_');

    if (shouldCreateInvite) {
      const inviteId = emailToInviteId(normalizedEmail);
      const inviteRef = doc(db, 'tenants', tenantId, 'invites', inviteId);
      const indexRef = doc(db, 'userInviteIndex', inviteId, 'items', tenantId);
      const existingInv = await getDoc(inviteRef);
      const now = cleanMember.updatedAt || new Date().toISOString();
      const status: 'pending' | 'claimed' =
        existingInv.exists() && (existingInv.data() as MemberInvite).status === 'claimed'
          ? 'claimed'
          : 'pending';
      const invite: MemberInvite = {
        id: inviteId,
        email: normalizedEmail,
        displayName: cleanMember.displayName,
        roleId: cleanMember.roleId,
        roleName: cleanMember.roleName,
        ...(cleanMember.division ? { division: cleanMember.division } : {}),
        ...(cleanMember.jobTitle ? { jobTitle: cleanMember.jobTitle } : {}),
        branchScope: cleanMember.branchScope,
        branchIds: cleanMember.branchIds,
        ...(typeof cleanMember.salary === 'number' ? { salary: cleanMember.salary } : {}),
        status,
        invitedByUid: actor.uid,
        createdAt: existingInv.exists() ? (existingInv.data() as MemberInvite).createdAt : now,
        updatedAt: now,
      };
      const indexItem: UserInviteIndexItem = {
        tenantId,
        tenantName: (tenantName || 'Perusahaan PV2').slice(0, 120),
        inviteId,
        email: normalizedEmail,
        roleId: cleanMember.roleId,
        roleName: cleanMember.roleName,
        status,
        updatedAt: now,
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'tenants', tenantId, 'members', cleanMember.uid), {
        ...cleanMember,
        inviteId,
      });
      if (existingInv.exists()) {
        batch.update(inviteRef, {
          email: invite.email,
          displayName: invite.displayName,
          roleId: invite.roleId,
          roleName: invite.roleName,
          ...(invite.division ? { division: invite.division } : {}),
          ...(invite.jobTitle ? { jobTitle: invite.jobTitle } : {}),
          branchScope: invite.branchScope,
          branchIds: invite.branchIds,
          ...(typeof invite.salary === 'number' ? { salary: invite.salary } : {}),
          status: invite.status,
          updatedAt: invite.updatedAt,
        });
      } else {
        batch.set(inviteRef, invite);
      }
      batch.set(indexRef, indexItem);
      await batch.commit();
    } else if (
      cleanMember.roleId !== 'owner' &&
      Boolean(normalizedEmail) &&
      !cleanMember.uid.startsWith('emp_')
    ) {
      // Real Firebase Auth UID (created by Owner/Developer via provisioningAuth or linked manually):
      // record linkedUid in userInviteIndex so the employee enters directly even on first login.
      const inviteId = emailToInviteId(normalizedEmail);
      const indexRef = doc(db, 'userInviteIndex', inviteId, 'items', tenantId);
      const now = cleanMember.updatedAt || new Date().toISOString();
      const indexItem: UserInviteIndexItem = {
        tenantId,
        tenantName: (tenantName || 'Perusahaan PV2').slice(0, 120),
        inviteId,
        email: normalizedEmail,
        roleId: cleanMember.roleId,
        roleName: cleanMember.roleName,
        status: 'claimed',
        linkedUid: cleanMember.uid,
        updatedAt: now,
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'tenants', tenantId, 'members', cleanMember.uid), cleanMember);
      batch.set(indexRef, indexItem);
      await batch.commit();
    } else {
      await setDoc(doc(db, 'tenants', tenantId, 'members', cleanMember.uid), cleanMember);
    }

    await logAudit(
      tenantId,
      actor,
      'MEMBER_SAVED',
      'hrm',
      `Menyimpan data karyawan ${cleanMember.displayName} (${cleanMember.roleName}).`,
      cleanMember.uid,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMemberInvite(tenantId: string, email: string): Promise<void> {
  const inviteId = emailToInviteId(email);
  if (!inviteId) return;
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'invites', inviteId));
  } catch {
    // Ignore if invite does not exist
  }
  try {
    await deleteDoc(doc(db, 'userInviteIndex', inviteId, 'items', tenantId));
  } catch {
    // Ignore if index item does not exist
  }
}

/**
 * Automatically checks for any pending company invitations addressed to the user's
 * verified email and claims them on login so cashiers/staff enter directly without
 * filling out a company registration or code form.
 */
export async function autoClaimPendingInvites(
  user: { uid: string; email: string; displayName: string },
): Promise<string[]> {
  const normalizedEmail = user.email.trim().toLowerCase();
  if (!normalizedEmail) return [];
  const inviteId = emailToInviteId(normalizedEmail);
  if (!inviteId) return [];

  const claimedTenantIds: string[] = [];
  try {
    const q = query(
      collection(db, 'userInviteIndex', inviteId, 'items'),
      where('email', '==', normalizedEmail),
      limit(10),
    );
    const idxSnap = await getDocs(q);
    if (idxSnap.empty) return [];

    const now = new Date().toISOString();
    for (const d of idxSnap.docs) {
      const idxItem = d.data() as UserInviteIndexItem;
      if (idxItem.status !== 'pending') continue;
      const tenantId = idxItem.tenantId;
      try {
        const memberRef = doc(db, 'tenants', tenantId, 'members', user.uid);
        const existingMember = await getDoc(memberRef);
        if (existingMember.exists()) {
          claimedTenantIds.push(tenantId);
          continue;
        }
        const inviteRef = doc(db, 'tenants', tenantId, 'invites', inviteId);
        const invSnap = await getDoc(inviteRef);
        if (!invSnap.exists()) continue;
        const invite = invSnap.data() as MemberInvite;
        if (invite.status !== 'pending' || invite.email.toLowerCase() !== normalizedEmail) continue;

        const newMember: TenantMember = {
          uid: user.uid,
          email: normalizedEmail,
          displayName: user.displayName || invite.displayName,
          roleId: invite.roleId,
          roleName: invite.roleName,
          ...(invite.division ? { division: invite.division } : {}),
          ...(invite.jobTitle ? { jobTitle: invite.jobTitle } : {}),
          branchScope: invite.branchScope,
          branchIds: invite.branchIds,
          status: 'active',
          ...(typeof invite.salary === 'number' ? { salary: invite.salary } : {}),
          inviteId,
          createdAt: now,
          updatedAt: now,
        };

        const batch = writeBatch(db);
        batch.set(memberRef, newMember);
        batch.update(inviteRef, {
          status: 'claimed',
          claimedByUid: user.uid,
          claimedAt: now,
          updatedAt: now,
        });
        batch.update(doc(db, 'userInviteIndex', inviteId, 'items', tenantId), {
          status: 'claimed',
          updatedAt: now,
        });
        await batch.commit();
        claimedTenantIds.push(tenantId);
      } catch (err) {
        console.warn('Auto-claim invite skipped for tenant:', tenantId, err);
      }
    }

    if (claimedTenantIds.length > 0) {
      const profRef = doc(db, 'userProfiles', user.uid);
      const profSnap = await getDoc(profRef);
      const existingIds = profSnap.exists() ? ((profSnap.data() as UserProfile).tenantIds || []) : [];
      const nextIds = Array.from(new Set([...claimedTenantIds, ...existingIds])).slice(0, 20);
      if (profSnap.exists()) {
        await updateDoc(profRef, {
          defaultTenantId: (profSnap.data() as UserProfile).defaultTenantId || claimedTenantIds[0],
          tenantIds: nextIds,
          updatedAt: now,
        });
      }
    }
  } catch (err) {
    console.warn('Auto-claim index check skipped:', err);
  }
  return claimedTenantIds;
}

/**
 * Finds tenant IDs where the signed-in user already has an Owner-provisioned account
 * matched by their unforgeable Firebase Auth UID (works even before email verification).
 */
export async function lookupLinkedTenantIds(
  user: { uid: string; email: string; displayName: string },
): Promise<string[]> {
  const normalizedEmail = user.email.trim().toLowerCase();
  if (!normalizedEmail) return [];
  const inviteId = emailToInviteId(normalizedEmail);
  if (!inviteId) return [];

  try {
    const q = query(
      collection(db, 'userInviteIndex', inviteId, 'items'),
      where('linkedUid', '==', user.uid),
      limit(10),
    );
    const snap = await getDocs(q);
    if (snap.empty) return [];
    const tenantIds = snap.docs
      .map((d) => (d.data() as UserInviteIndexItem).tenantId)
      .filter(Boolean);

    if (tenantIds.length > 0) {
      const now = new Date().toISOString();
      const profRef = doc(db, 'userProfiles', user.uid);
      const profSnap = await getDoc(profRef);
      const existingIds = profSnap.exists() ? ((profSnap.data() as UserProfile).tenantIds || []) : [];
      const nextIds = Array.from(new Set([...tenantIds, ...existingIds])).slice(0, 20);
      if (profSnap.exists()) {
        await updateDoc(profRef, {
          defaultTenantId: (profSnap.data() as UserProfile).defaultTenantId || tenantIds[0],
          tenantIds: nextIds,
          updatedAt: now,
        });
      } else {
        await setDoc(profRef, {
          uid: user.uid,
          email: normalizedEmail,
          displayName: user.displayName || normalizedEmail.split('@')[0] || 'Karyawan',
          defaultTenantId: tenantIds[0],
          tenantIds: nextIds,
          createdAt: now,
          updatedAt: now,
        } satisfies UserProfile);
      }
    }
    return tenantIds;
  } catch (err) {
    console.warn('Linked tenant lookup skipped:', err);
    return [];
  }
}

export async function joinTenantBySlug(
  slug: string,
  user: { uid: string; email: string; displayName: string },
): Promise<Tenant> {
  const cleanSlug = slugify(slug);
  if (cleanSlug.length < 2) {
    throw new Error('Masukkan kode / slug perusahaan yang valid (minimal 2 karakter).');
  }

  const tenantId = await lookupTenantBySlug(cleanSlug);
  if (!tenantId) {
    throw new Error(`Perusahaan dengan kode "${cleanSlug}" tidak ditemukan. Periksa kembali kode dari pemilik toko.`);
  }

  const now = new Date().toISOString();
  const normalizedEmail = user.email.trim().toLowerCase();

  // Helper to attach tenantId into the user's own profile index
  const attachToProfile = async () => {
    const profRef = doc(db, 'userProfiles', user.uid);
    const profSnap = await getDoc(profRef);
    const existingIds = profSnap.exists() ? ((profSnap.data() as UserProfile).tenantIds || []) : [];
    const nextIds = Array.from(new Set([tenantId, ...existingIds])).slice(0, 20);
    if (profSnap.exists()) {
      await updateDoc(profRef, {
        defaultTenantId: tenantId,
        tenantIds: nextIds,
        updatedAt: now,
      });
    } else {
      await setDoc(profRef, {
        uid: user.uid,
        email: normalizedEmail,
        displayName: user.displayName || normalizedEmail.split('@')[0] || 'Karyawan',
        defaultTenantId: tenantId,
        tenantIds: nextIds,
        createdAt: now,
        updatedAt: now,
      } satisfies UserProfile);
    }
  };

  // Case 1: User already has an active member document (e.g. Owner linked their UID directly)
  const memberRef = doc(db, 'tenants', tenantId, 'members', user.uid);
  const memberSnap = await getDoc(memberRef);
  if (memberSnap.exists()) {
    const m = memberSnap.data() as TenantMember;
    if (m.status !== 'active') {
      throw new Error('Akun karyawan Anda di perusahaan ini sedang dinonaktifkan.');
    }
    await attachToProfile();
    const tSnap = await getDoc(doc(db, 'tenants', tenantId));
    if (!tSnap.exists()) throw new Error('Data perusahaan tidak dapat diakses.');
    return tSnap.data() as Tenant;
  }

  // Case 2: Claim pending email invitation matching verified auth email
  const inviteId = emailToInviteId(normalizedEmail);
  const inviteRef = doc(db, 'tenants', tenantId, 'invites', inviteId);
  let inviteSnap;
  try {
    inviteSnap = await getDoc(inviteRef);
  } catch {
    throw new Error(
      `Email ${normalizedEmail} belum didaftarkan oleh pemilik perusahaan "${cleanSlug}". Minta Owner menambahkan email Anda di SDM & Hak Akses → Karyawan.`,
    );
  }

  if (!inviteSnap.exists()) {
    throw new Error(
      `Email ${normalizedEmail} belum didaftarkan oleh pemilik perusahaan "${cleanSlug}". Minta Owner menambahkan email Anda di SDM & Hak Akses → Karyawan.`,
    );
  }

  const invite = inviteSnap.data() as MemberInvite;
  if (invite.status === 'claimed' && invite.claimedByUid && invite.claimedByUid !== user.uid) {
    throw new Error('Undangan untuk email ini sudah digunakan oleh akun lain.');
  }
  if (invite.email.toLowerCase() !== normalizedEmail) {
    throw new Error('Email akun tidak sesuai dengan data undangan.');
  }

  try {
    const newMember: TenantMember = {
      uid: user.uid,
      email: normalizedEmail,
      displayName: user.displayName || invite.displayName,
      roleId: invite.roleId,
      roleName: invite.roleName,
      ...(invite.division ? { division: invite.division } : {}),
      ...(invite.jobTitle ? { jobTitle: invite.jobTitle } : {}),
      branchScope: invite.branchScope,
      branchIds: invite.branchIds,
      status: 'active',
      ...(typeof invite.salary === 'number' ? { salary: invite.salary } : {}),
      inviteId,
      createdAt: now,
      updatedAt: now,
    };

    const batch = writeBatch(db);
    batch.set(memberRef, newMember);
    batch.update(inviteRef, {
      status: 'claimed',
      claimedByUid: user.uid,
      claimedAt: now,
      updatedAt: now,
    });
    await batch.commit();
    try {
      await updateDoc(doc(db, 'userInviteIndex', inviteId, 'items', tenantId), {
        status: 'claimed',
        updatedAt: now,
      });
    } catch {
      // Optional index sync
    }

    await attachToProfile();
    const tSnap = await getDoc(doc(db, 'tenants', tenantId));
    if (!tSnap.exists()) throw new Error('Data perusahaan tidak dapat dimuat setelah bergabung.');
    return tSnap.data() as Tenant;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/members/${user.uid}`);
  }
}

export async function queryLowStockProducts(tenantId: string): Promise<Product[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'tenants', tenantId, 'products'), where('status', '==', 'active'), limit(100)),
    );
    return snap.docs.map((d) => d.data() as Product).filter((p) => p.totalStock <= p.minStock);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/products`);
  }
}

export async function getPlatformBillingConfig(): Promise<PlatformBillingConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'billing'));
    return snap.exists() ? (snap.data() as PlatformBillingConfig) : null;
  } catch {
    return null;
  }
}

export async function savePlatformBillingConfig(
  input: Omit<PlatformBillingConfig, 'updatedAt'>,
): Promise<PlatformBillingConfig> {
  const payload: PlatformBillingConfig = {
    bankName: input.bankName.trim().slice(0, 80),
    accountNumber: input.accountNumber.trim().slice(0, 64),
    accountHolder: input.accountHolder.trim().slice(0, 120),
    secondaryBankName: (input.secondaryBankName || '').trim().slice(0, 80),
    secondaryAccountNumber: (input.secondaryAccountNumber || '').trim().slice(0, 64),
    secondaryAccountHolder: (input.secondaryAccountHolder || '').trim().slice(0, 120),
    whatsappNumber: (input.whatsappNumber || '').replace(/[^0-9+]/g, '').slice(0, 32),
    paymentInstructions: (input.paymentInstructions || '').trim().slice(0, 500),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'platformConfig', 'billing'), payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformConfig/billing');
  }
}

const PLATFORM_BRANDING_CACHE_KEY = 'pv2_platform_branding';

export const DEFAULT_PLATFORM_BRANDING: PlatformBrandingConfig = {
  appName: 'PV2 Retail',
  badgeText: 'PV2',
  appLogoUrl: '',
  updatedAt: '',
};

export function readCachedPlatformBranding(): PlatformBrandingConfig {
  try {
    const raw = localStorage.getItem(PLATFORM_BRANDING_CACHE_KEY);
    if (!raw) return DEFAULT_PLATFORM_BRANDING;
    const parsed = JSON.parse(raw) as Partial<PlatformBrandingConfig>;
    return {
      appName:
        typeof parsed.appName === 'string' && parsed.appName.trim()
          ? parsed.appName.trim().slice(0, 60)
          : DEFAULT_PLATFORM_BRANDING.appName,
      badgeText:
        typeof parsed.badgeText === 'string' && parsed.badgeText.trim()
          ? parsed.badgeText.trim().slice(0, 8)
          : DEFAULT_PLATFORM_BRANDING.badgeText,
      appLogoUrl: typeof parsed.appLogoUrl === 'string' ? parsed.appLogoUrl.trim().slice(0, 200000) : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return DEFAULT_PLATFORM_BRANDING;
  }
}

function writeCachedPlatformBranding(cfg: PlatformBrandingConfig): void {
  try {
    localStorage.setItem(PLATFORM_BRANDING_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // localStorage unavailable or full
  }
}

export async function getPlatformBrandingConfig(): Promise<PlatformBrandingConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'branding'));
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<PlatformBrandingConfig>;
    const normalized: PlatformBrandingConfig = {
      appName:
        typeof data.appName === 'string' && data.appName.trim()
          ? data.appName.trim().slice(0, 60)
          : DEFAULT_PLATFORM_BRANDING.appName,
      badgeText:
        typeof data.badgeText === 'string' && data.badgeText.trim()
          ? data.badgeText.trim().slice(0, 8)
          : DEFAULT_PLATFORM_BRANDING.badgeText,
      appLogoUrl: typeof data.appLogoUrl === 'string' ? data.appLogoUrl.trim().slice(0, 200000) : '',
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
    };
    writeCachedPlatformBranding(normalized);
    return normalized;
  } catch {
    return null;
  }
}

export async function savePlatformBrandingConfig(
  input: Omit<PlatformBrandingConfig, 'updatedAt'>,
): Promise<PlatformBrandingConfig> {
  const payload: PlatformBrandingConfig = {
    appName: input.appName.trim().slice(0, 60) || DEFAULT_PLATFORM_BRANDING.appName,
    badgeText: input.badgeText.trim().slice(0, 8) || DEFAULT_PLATFORM_BRANDING.badgeText,
    appLogoUrl: (input.appLogoUrl || '').trim().slice(0, 200000),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'platformConfig', 'branding'), payload);
    writeCachedPlatformBranding(payload);
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platformConfig/branding');
  }
}

