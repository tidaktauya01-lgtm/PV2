export type PermissionAction =
  | 'view'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'export'
  | 'manage';

export type ModuleKey =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'inventory'
  | 'purchasing'
  | 'crm'
  | 'accounting'
  | 'hrm'
  | 'branches'
  | 'bi'
  | 'ai'
  | 'settings'
  | 'platform';

export type PlanId = 'trial' | 'starter' | 'growth' | 'enterprise';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'cancelled';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  defaultTenantId?: string;
  tenantIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  subdomain?: string;
  customDomain?: string;
  logoUrl?: string;
  brandColor: string;
  industry?: string;
  email?: string;
  phone?: string;
  address?: string;
  currency: 'IDR' | 'USD' | 'SGD';
  taxRate: number;
  receiptFooter?: string;
  qrisPayload?: string;
  qrisMerchantName?: string;
  qrisImageUrl?: string;
  planId: PlanId;
  subscriptionStatus: SubscriptionStatus;
  enabledModules: string[];
  ownerUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface TenantMember {
  uid: string;
  email: string;
  displayName: string;
  roleId: string;
  roleName: string;
  division?: string;
  jobTitle?: string;
  branchScope: 'all' | 'selected';
  branchIds: string[];
  status: 'active' | 'inactive';
  salary?: number;
  inviteId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberInvite {
  id: string;
  email: string;
  displayName: string;
  roleId: string;
  roleName: string;
  division?: string;
  jobTitle?: string;
  branchScope: 'all' | 'selected';
  branchIds: string[];
  salary?: number;
  status: 'pending' | 'claimed';
  claimedByUid?: string;
  claimedAt?: string;
  invitedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserInviteIndexItem {
  tenantId: string;
  tenantName: string;
  inviteId: string;
  email: string;
  roleId: string;
  roleName: string;
  status: 'pending' | 'claimed';
  linkedUid?: string;
  updatedAt: string;
}

export interface RoleDefinition {
  id: string;
  name: string;
  description?: string;
  isSystem: boolean;
  permissions: Record<string, PermissionAction[]>;
  createdAt: string;
  updatedAt: string;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  address?: string;
  phone?: string;
  managerName?: string;
  status: 'active' | 'inactive';
  isMain: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  description?: string;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  categoryId?: string;
  categoryName?: string;
  unit: string;
  variant?: string;
  costPrice: number;
  sellPrice: number;
  specialPrice?: number;
  discountPercent?: number;
  minStock: number;
  status: 'active' | 'inactive';
  description?: string;
  imageUrl?: string;
  branchStock: Record<string, number>;
  totalStock: number;
  createdAt: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  sku?: string;
  branchId: string;
  branchName?: string;
  targetBranchId?: string;
  type: 'in' | 'out' | 'sale' | 'return' | 'transfer' | 'adjustment' | 'opname' | 'purchase';
  qtyChange: number;
  stockBefore: number;
  stockAfter: number;
  referenceId?: string;
  note?: string;
  createdByUid: string;
  createdByName?: string;
  createdAt: string;
}

export interface SaleItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  qty: number;
  costPrice: number;
  unitPrice: number;
  discountAmount: number;
  lineTotal: number;
}

export interface Sale {
  id: string;
  invoiceNo: string;
  branchId: string;
  branchName?: string;
  cashierUid: string;
  cashierName?: string;
  shiftId?: string;
  customerId?: string;
  customerName?: string;
  itemsCount: number;
  subtotal: number;
  discountAmount?: number;
  taxAmount?: number;
  totalAmount: number;
  paidAmount: number;
  changeAmount?: number;
  paymentMethod: 'cash' | 'qris' | 'transfer' | 'card' | 'split' | 'credit';
  cashPortion?: number;
  nonCashPortion?: number;
  paymentStatus: 'paid' | 'partial' | 'unpaid';
  status: 'completed' | 'voided' | 'returned';
  voidReason?: string;
  note?: string;
  items: SaleItem[];
  createdAt: string;
  updatedAt: string;
}

export interface CashShift {
  id: string;
  branchId: string;
  branchName?: string;
  cashierUid: string;
  cashierName?: string;
  openingCash: number;
  cashSalesTotal: number;
  nonCashSalesTotal: number;
  transactionCount: number;
  closingCash?: number;
  expectedCash?: number;
  variance?: number;
  status: 'open' | 'closed';
  note?: string;
  openedAt: string;
  closedAt?: string;
}

export interface Customer {
  id: string;
  code?: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  segment: 'regular' | 'member' | 'vip' | 'wholesale';
  discountPercent?: number;
  loyaltyPoints: number;
  receivableBalance: number;
  totalSpent: number;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  code?: string;
  name: string;
  contactName?: string;
  email?: string;
  phone?: string;
  address?: string;
  payableBalance: number;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrderItem {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName?: string;
  branchId: string;
  branchName?: string;
  items: PurchaseOrderItem[];
  itemsCount?: number;
  totalAmount: number;
  paidAmount: number;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  status: 'draft' | 'ordered' | 'received' | 'cancelled';
  note?: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
  balance: number;
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface JournalLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

export interface JournalEntry {
  id: string;
  entryNo: string;
  date: string;
  description: string;
  source: 'manual' | 'pos' | 'purchase' | 'expense' | 'payment' | 'payroll';
  referenceId?: string;
  totalDebit: number;
  totalCredit: number;
  lines: JournalLine[];
  createdByUid: string;
  createdByName?: string;
  createdAt: string;
}

export interface Attendance {
  id: string;
  memberUid: string;
  memberName: string;
  branchId: string;
  branchName?: string;
  date: string;
  clockIn?: string;
  clockOut?: string;
  shiftName?: string;
  status: 'present' | 'late' | 'absent' | 'leave';
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName?: string;
  actorRole?: string;
  action: string;
  module: string;
  entityId?: string;
  summary: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'alert' | 'success';
  module: string;
  targetRoles: string[];
  readByUids: string[];
  createdAt: string;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  planId: PlanId;
  periodLabel: string;
  amount: number;
  setupFee?: number;
  status: 'paid' | 'pending' | 'overdue';
  dueDate?: string;
  paidAt?: string;
  createdAt: string;
}

export interface BackupRecord {
  id: string;
  label: string;
  type: 'manual_export' | 'scheduled_snapshot';
  recordCount: number;
  status: 'completed' | 'verified';
  triggeredByUid: string;
  createdAt: string;
}

export interface PlatformBillingConfig {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  secondaryBankName?: string;
  secondaryAccountNumber?: string;
  secondaryAccountHolder?: string;
  whatsappNumber?: string;
  paymentInstructions?: string;
  updatedAt: string;
}

export interface PlatformBrandingConfig {
  appName: string;
  badgeText: string;
  appLogoUrl?: string;
  updatedAt: string;
}

