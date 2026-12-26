import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Maximize2,
  Minus,
  Package,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import {
  completePosCheckout,
  logAudit,
  updateTenantDoc,
  upsertTenantDoc,
} from '../services/firestoreService';
import { formatCurrency, formatDateTime, makeId } from '../lib/permissions';
import { isSafeImageUrl } from '../lib/imageUpload';
import { triggerTaptic } from '../lib/taptic';
import { QrisDisplay } from './QrisDisplay';
import {
  Account,
  Branch,
  CashShift,
  Category,
  Customer,
  Product,
  Sale,
  SaleItem,
  Tenant,
  TenantMember,
} from '../types/retail';

interface Props {
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  activeBranchId: string;
  categories: Category[];
  products: Product[];
  sales: Sale[];
  cashShifts: CashShift[];
  customers: Customer[];
  accounts: Account[];
  canVoid: boolean;
  onOpenSettings?: () => void;
  onRefresh: () => Promise<void>;
}

interface CartRow {
  product: Product;
  qty: number;
  discountPercent: number;
}

export function PosModule({
  tenant,
  member,
  branches,
  activeBranchId,
  categories,
  products,
  sales,
  cashShifts,
  customers,
  accounts,
  canVoid,
  onOpenSettings,
  onRefresh,
}: Props) {
  const effectiveBranchId =
    activeBranchId === 'all' ? branches[0]?.id || 'br_main' : activeBranchId;
  const activeBranch = branches.find((b) => b.id === effectiveBranchId);

  const [tab, setTab] = useState<'register' | 'history' | 'shift'>('register');
  const [orderType, setOrderType] = useState<'dine' | 'pickup' | 'delivery'>('dine');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [cart, setCart] = useState<CartRow[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [orderDiscountPct, setOrderDiscountPct] = useState('0');
  const [applyTax, setApplyTax] = useState(tenant.taxRate > 0);
  const [paymentMethod, setPaymentMethod] = useState<Sale['paymentMethod']>('cash');
  const [cashTendered, setCashTendered] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [openingCashInput, setOpeningCashInput] = useState('500000');
  const [closingCashInput, setClosingCashInput] = useState('');
  const [voidTarget, setVoidTarget] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [qrisModalOpen, setQrisModalOpen] = useState(false);
  const [pulsedProductId, setPulsedProductId] = useState<string | null>(null);
  const [shakenProductId, setShakenProductId] = useState<string | null>(null);
  const [orderPopTick, setOrderPopTick] = useState(0);
  const pulseTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  const flashProductPulse = (productId: string) => {
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    setPulsedProductId(null);
    window.requestAnimationFrame(() => {
      setPulsedProductId(productId);
      pulseTimerRef.current = window.setTimeout(() => setPulsedProductId(null), 340);
    });
  };

  const flashProductShake = (productId: string) => {
    if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    setShakenProductId(null);
    window.requestAnimationFrame(() => {
      setShakenProductId(productId);
      shakeTimerRef.current = window.setTimeout(() => setShakenProductId(null), 300);
    });
  };

  const hasQrisConfigured = Boolean(tenant.qrisPayload?.trim() || tenant.qrisImageUrl?.trim());
  const orderTypeLabel = orderType === 'dine' ? 'Di Tempat' : orderType === 'pickup' ? 'Ambil' : 'Antar';
  const todayLabel = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const openShift = useMemo(
    () =>
      cashShifts.find(
        (sh) => sh.status === 'open' && sh.branchId === effectiveBranchId && sh.cashierUid === member.uid,
      ) || null,
    [cashShifts, effectiveBranchId, member.uid],
  );

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId) || null;

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (p.status !== 'active') return false;
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter]);

  const branchSales = useMemo(
    () => sales.filter((s) => activeBranchId === 'all' || s.branchId === activeBranchId),
    [sales, activeBranchId],
  );

  const addToCart = (prod: Product) => {
    const avail = prod.branchStock?.[effectiveBranchId] ?? 0;
    if (avail <= 0) {
      triggerTaptic('warning');
      flashProductShake(prod.id);
      setError(`Stok ${prod.name} di ${activeBranch?.name || 'cabang ini'} sedang habis.`);
      return;
    }
    const existing = cart.find((r) => r.product.id === prod.id);
    if (existing && existing.qty + 1 > avail) {
      triggerTaptic('warning');
      flashProductShake(prod.id);
      setError(`Maksimal stok tersedia untuk ${prod.name} adalah ${avail} ${prod.unit}.`);
      return;
    }
    setError('');
    triggerTaptic('medium');
    flashProductPulse(prod.id);
    setOrderPopTick((v) => v + 1);
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.product.id === prod.id);
      if (idx >= 0) {
        const nextQty = prev[idx].qty + 1;
        if (nextQty > avail) return prev;
        return prev.map((r, i) => (i === idx ? { ...r, qty: nextQty } : r));
      }
      return [...prev, { product: prod, qty: 1, discountPercent: prod.discountPercent || 0 }];
    });
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = search.trim().toLowerCase();
    if (!q) return;
    const match = products.find(
      (p) => p.status === 'active' && ((p.barcode || '').toLowerCase() === q || p.sku.toLowerCase() === q),
    );
    if (match) {
      addToCart(match);
      setSearch('');
    }
  };

  const updateCartQty = (productId: string, delta: number) => {
    const item = cart.find((r) => r.product.id === productId);
    if (item && delta > 0) {
      const avail = item.product.branchStock?.[effectiveBranchId] ?? 0;
      if (item.qty + delta > avail) {
        triggerTaptic('warning');
        return;
      }
    }
    triggerTaptic('light');
    setOrderPopTick((v) => v + 1);
    setCart((prev) =>
      prev
        .map((r) => {
          if (r.product.id !== productId) return r;
          const avail = r.product.branchStock?.[effectiveBranchId] ?? 0;
          const nextQty = Math.min(avail, r.qty + delta);
          return nextQty <= 0 ? null : { ...r, qty: nextQty };
        })
        .filter((x): x is CartRow => Boolean(x)),
    );
  };

  const totals = useMemo(() => {
    const subtotal = cart.reduce((acc, r) => {
      const raw = r.product.sellPrice * r.qty;
      const disc = raw * (r.discountPercent / 100);
      return acc + (raw - disc);
    }, 0);
    const custDiscPct = selectedCustomer?.discountPercent || 0;
    const ordDiscPct = Math.max(Number(orderDiscountPct) || 0, custDiscPct);
    const discountAmount = Math.round(subtotal * (Math.min(ordDiscPct, 100) / 100));
    const afterDiscount = Math.max(0, subtotal - discountAmount);
    const taxAmount = applyTax ? Math.round(afterDiscount * (tenant.taxRate / 100)) : 0;
    const total = afterDiscount + taxAmount;
    const itemsCount = cart.reduce((acc, r) => acc + r.qty, 0);
    return { subtotal, discountAmount, taxAmount, total, itemsCount, effectiveDiscPct: ordDiscPct };
  }, [cart, selectedCustomer, orderDiscountPct, applyTax, tenant.taxRate]);

  const handleCheckout = async () => {
    if (!cart.length) {
      triggerTaptic('warning');
      return;
    }
    if (paymentMethod === 'credit' && !selectedCustomer) {
      triggerTaptic('warning');
      setError('Pilih pelanggan CRM terlebih dahulu untuk transaksi tempo/piutang.');
      return;
    }

    let paidAmount = totals.total;
    let cashPortion = 0;
    let nonCashPortion = 0;
    let paymentStatus: Sale['paymentStatus'] = 'paid';
    let changeAmount = 0;

    if (paymentMethod === 'cash') {
      const tendered = Number(cashTendered) || totals.total;
      if (tendered < totals.total) {
        triggerTaptic('warning');
        setError('Nominal uang tunai kurang dari total tagihan.');
        return;
      }
      paidAmount = tendered;
      changeAmount = tendered - totals.total;
      cashPortion = totals.total;
    } else if (paymentMethod === 'split') {
      const cp = Math.max(0, Number(splitCash) || 0);
      if (cp > totals.total) {
        triggerTaptic('warning');
        setError('Porsi tunai melebihi total tagihan.');
        return;
      }
      cashPortion = cp;
      nonCashPortion = totals.total - cp;
      paidAmount = totals.total;
    } else if (paymentMethod === 'credit') {
      paidAmount = 0;
      paymentStatus = 'unpaid';
    } else {
      nonCashPortion = totals.total;
    }

    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const now = new Date().toISOString();
      const saleItems: SaleItem[] = cart.map((r) => {
        const lineRaw = r.product.sellPrice * r.qty;
        const lineDisc = Math.round(lineRaw * (r.discountPercent / 100));
        return {
          productId: r.product.id,
          sku: r.product.sku,
          name: r.product.name,
          unit: r.product.unit,
          qty: r.qty,
          costPrice: r.product.costPrice,
          unitPrice: r.product.sellPrice,
          discountAmount: lineDisc,
          lineTotal: lineRaw - lineDisc,
        };
      });

      const sale: Sale = {
        id: makeId('sal'),
        invoiceNo: `INV-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`,
        branchId: effectiveBranchId,
        branchName: activeBranch?.name || 'Cabang Pusat',
        cashierUid: member.uid,
        cashierName: member.displayName,
        ...(openShift ? { shiftId: openShift.id } : {}),
        ...(selectedCustomer ? { customerId: selectedCustomer.id, customerName: selectedCustomer.name } : {}),
        itemsCount: totals.itemsCount,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxAmount: totals.taxAmount,
        totalAmount: totals.total,
        paidAmount,
        changeAmount,
        paymentMethod,
        cashPortion,
        nonCashPortion,
        paymentStatus,
        status: 'completed',
        note: note.trim() ? `[${orderTypeLabel}] ${note.trim()}` : `[${orderTypeLabel}]`,
        items: saleItems,
        createdAt: now,
        updatedAt: now,
      };

      await completePosCheckout({
        tenantId: tenant.id,
        sale,
        products,
        actor: { uid: member.uid, name: member.displayName, role: member.roleName },
        activeShift: openShift,
        customer: selectedCustomer,
        accounts,
      });

      triggerTaptic('success');
      setReceiptSale(sale);
      setCart([]);
      setCashTendered('');
      setSplitCash('');
      setNote('');
      setOrderDiscountPct('0');
      setFeedback(`Transaksi ${sale.invoiceNo} berhasil disimpan.`);
      await onRefresh();
    } catch (err) {
      triggerTaptic('error');
      setError(err instanceof Error ? err.message : 'Gagal menyelesaikan transaksi.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenShift = async () => {
    setBusy(true);
    setError('');
    try {
      const now = new Date().toISOString();
      const shift: CashShift = {
        id: makeId('shf'),
        branchId: effectiveBranchId,
        branchName: activeBranch?.name || 'Cabang Pusat',
        cashierUid: member.uid,
        cashierName: member.displayName,
        openingCash: Math.max(0, Number(openingCashInput) || 0),
        cashSalesTotal: 0,
        nonCashSalesTotal: 0,
        transactionCount: 0,
        status: 'open',
        openedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'cashShifts', shift);
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'SHIFT_OPENED', 'pos', `Membuka shift kasir di ${shift.branchName} modal ${shift.openingCash}.`, shift.id);
      triggerTaptic('success');
      setFeedback('Shift kasir berhasil dibuka.');
      await onRefresh();
    } catch (err) {
      triggerTaptic('error');
      setError(err instanceof Error ? err.message : 'Gagal membuka shift.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async () => {
    if (!openShift) return;
    setBusy(true);
    setError('');
    try {
      const expected = openShift.openingCash + openShift.cashSalesTotal;
      const closing = Math.max(0, Number(closingCashInput) || 0);
      await updateTenantDoc(tenant.id, 'cashShifts', openShift.id, {
        closingCash: closing,
        expectedCash: expected,
        variance: closing - expected,
        status: 'closed',
        closedAt: new Date().toISOString(),
      });
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'SHIFT_CLOSED', 'pos', `Menutup shift kasir selisih ${closing - expected}.`, openShift.id);
      triggerTaptic('success');
      setClosingCashInput('');
      setFeedback('Shift kasir berhasil ditutup dan direkap.');
      await onRefresh();
    } catch (err) {
      triggerTaptic('error');
      setError(err instanceof Error ? err.message : 'Gagal menutup shift.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget || !voidReason.trim()) return;
    setBusy(true);
    try {
      await updateTenantDoc(tenant.id, 'sales', voidTarget.id, {
        status: 'voided',
        voidReason: voidReason.trim(),
        updatedAt: new Date().toISOString(),
      });
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'SALE_VOIDED', 'pos', `Membatalkan transaksi ${voidTarget.invoiceNo}: ${voidReason.trim()}`, voidTarget.id);
      triggerTaptic('warning');
      setVoidTarget(null);
      setVoidReason('');
      setFeedback('Transaksi telah dibatalkan.');
      await onRefresh();
    } catch (err) {
      triggerTaptic('error');
      setError(err instanceof Error ? err.message : 'Gagal membatalkan transaksi.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Header matching clean reference POS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {isSafeImageUrl(tenant.logoUrl) && (
            <div className="w-12 h-12 rounded-2xl bg-white border border-[#dcebff] dark:border-sky-800/50 shadow-[0_6px_18px_rgba(14,76,160,0.08)] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src={tenant.logoUrl}
                alt={`Logo ${tenant.name}`}
                className="w-full h-full object-contain"
              />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#3b72b5] dark:text-sky-400/90 truncate">
              {todayLabel} · {activeBranch?.name || 'Cabang Pusat'}
            </p>
            <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-[#0b2545] dark:text-white mt-0.5 truncate">
              {tenant.name}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {tab === 'register' && (
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[#3b72b5] dark:text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="Cari produk atau scan barcode..."
                className="w-full pl-10 pr-10 py-2.5 text-sm rounded-full border border-[#d6e7ff] dark:border-sky-800/60 bg-white/95 dark:bg-[#0d1f3a] text-[#0b2545] dark:text-white placeholder:text-[#5d7ca6] shadow-[0_4px_14px_rgba(14,76,160,0.06)] focus:outline-none focus:border-[#007aff]"
              />
              <Barcode className="w-4 h-4 text-[#3b72b5] dark:text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          )}
          <div className="inline-flex items-center gap-1 p-1 bg-[#e3effe]/90 dark:bg-[#0d1f3a] border border-[#cfe3ff] dark:border-sky-800/60 rounded-full shadow-[0_4px_12px_rgba(14,76,160,0.05)]">
            {[
              { id: 'register', label: 'Kasir' },
              { id: 'history', label: 'Riwayat' },
              { id: 'shift', label: 'Shift Kas' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  triggerTaptic('selection');
                  setTab(t.id as typeof tab);
                }}
                className={`taptic-btn px-3.5 py-1.5 text-xs font-semibold rounded-full whitespace-nowrap shrink-0 ${
                  tab === t.id
                    ? 'bg-[#007aff] text-white shadow-[0_4px_12px_rgba(0,122,255,0.28)]'
                    : 'text-[#1e3d6b] dark:text-slate-300 hover:text-[#0b2545] dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError('')} className="ml-3 text-rose-500"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border border-[#cfe3ff] dark:border-blue-800 text-xs text-[#0055c4] dark:text-blue-300 flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback('')} className="ml-3 text-[#007aff]"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {tab === 'register' && (
        <div className="overflow-x-auto pb-2 -mx-1 px-1">
          <div className="grid grid-cols-12 gap-3 lg:gap-5 items-start min-w-[740px] md:min-w-0">
          {/* Left Product Catalog Grid (Always 3 per row matching desktop) */}
          <div className="col-span-8 space-y-3 lg:space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold tracking-tight text-[#0b2545] dark:text-white">
                Pilih Produk Terbaik
              </h2>
              {catFilter !== 'all' ? (
                <button
                  type="button"
                  onClick={() => setCatFilter('all')}
                  className="text-xs font-semibold text-[#007aff] dark:text-sky-400 hover:underline"
                >
                  Lihat Semua
                </button>
              ) : (
                <span className="text-xs font-medium text-[#3b72b5] dark:text-slate-400">
                  {filteredProducts.length} produk · Shift {openShift ? 'Aktif' : 'Belum Dibuka'}
                </span>
              )}
            </div>

            {/* Category Chip Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => {
                  triggerTaptic('selection');
                  setCatFilter('all');
                }}
                className={`taptic-btn px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${
                  catFilter === 'all'
                    ? 'bg-[#007aff] text-white shadow-[0_6px_14px_rgba(0,122,255,0.28)]'
                    : 'bg-white/90 dark:bg-[#0d1f3a] border border-[#d6e7ff] dark:border-sky-800/60 text-[#1e3d6b] dark:text-slate-300 hover:bg-white dark:hover:bg-[#142d52]'
                }`}
              >
                Semua
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    triggerTaptic('selection');
                    setCatFilter(c.id);
                  }}
                  className={`taptic-btn px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${
                    catFilter === c.id
                      ? 'bg-[#007aff] text-white shadow-[0_6px_14px_rgba(0,122,255,0.28)]'
                      : 'bg-white/90 dark:bg-[#0d1f3a] border border-[#d6e7ff] dark:border-sky-800/60 text-[#1e3d6b] dark:text-slate-300 hover:bg-white dark:hover:bg-[#142d52]'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            {filteredProducts.length === 0 ? (
              <div className="bg-white dark:bg-[#0c1a33] border border-[#dcebff] dark:border-sky-900/50 rounded-2xl p-12 text-center shadow-[0_10px_28px_rgba(14,76,160,0.06)]">
                <Search className="w-6 h-6 text-[#6b93c9] mx-auto mb-2" />
                <p className="text-sm text-[#4c6b94] dark:text-slate-400">
                  Tidak ada produk ditemukan untuk filter ini. Tambahkan produk beserta fotonya di modul Produk &amp; Katalog.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 lg:gap-4">
                {filteredProducts.map((p) => {
                  const stockQty = p.branchStock?.[effectiveBranchId] ?? 0;
                  const outOfStock = stockQty <= 0;
                  const hasImg = isSafeImageUrl(p.imageUrl);
                  const isPulsing = pulsedProductId === p.id;
                  const isShaking = shakenProductId === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => addToCart(p)}
                      className={`taptic-btn-soft group bg-white dark:bg-[#0c1a33] border border-[#dcebff] dark:border-sky-900/50 rounded-2xl p-2.5 lg:p-3.5 flex flex-col gap-2 lg:gap-3 shadow-[0_8px_24px_rgba(14,76,160,0.06)] ${
                        outOfStock
                          ? 'opacity-90 cursor-not-allowed'
                          : 'cursor-pointer hover:border-[#007aff]/60 hover:shadow-[0_12px_28px_rgba(0,122,255,0.12)]'
                      } ${isPulsing ? 'taptic-card-pulse' : ''} ${isShaking ? 'taptic-shake' : ''}`}
                    >
                      {/* Centered Product Photo */}
                      <div className="relative aspect-[4/3] rounded-xl bg-[#f5f9ff] dark:bg-slate-800/70 overflow-hidden flex items-center justify-center">
                        {hasImg ? (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-[#9bb8df] dark:text-slate-600">
                            <Package className="w-7 h-7 lg:w-9 lg:h-9" />
                            <span className="text-[9px] lg:text-[10px] font-medium uppercase tracking-wide">
                              {p.categoryName || 'Produk'}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Name + Bright Blue Price */}
                      <div className="flex-1 min-w-0 space-y-0.5 lg:space-y-1">
                        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-0.5 lg:gap-2">
                          <h3 className="text-xs lg:text-sm font-bold text-[#0b2545] dark:text-white line-clamp-1">
                            {p.name}
                          </h3>
                          <span className="text-xs lg:text-sm font-bold font-mono tabular-nums text-[#007aff] dark:text-sky-400 shrink-0">
                            {formatCurrency(p.sellPrice, tenant.currency)}
                          </span>
                        </div>
                        <p className="text-[10px] lg:text-[11px] text-[#4c6b94] dark:text-slate-400 line-clamp-1 lg:line-clamp-2 min-h-[1rem] lg:min-h-[2rem]">
                          {p.description || `${p.sku} · ${p.categoryName || 'Umum'} · ${p.unit}${p.variant ? ` (${p.variant})` : ''}`}
                        </p>
                      </div>

                      {/* Stock status + Add to Cart / Habis pill */}
                      <div className="flex items-center justify-between gap-1.5 pt-0.5 lg:pt-1">
                        <span className={`inline-flex items-center gap-1.5 text-[10px] lg:text-[11px] font-semibold tabular-nums truncate ${
                          outOfStock
                            ? 'text-rose-500 dark:text-rose-400'
                            : stockQty <= p.minStock
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[#3b5c8a] dark:text-slate-400'
                        }`}>
                          <span className={`w-2 h-2 rounded-full shrink-0 ${
                            outOfStock ? 'bg-rose-500' : 'bg-amber-400'
                          }`} />
                          {outOfStock ? 'Habis' : `Stok ${stockQty}`}
                        </span>
                        <button
                          type="button"
                          aria-disabled={outOfStock}
                          onClick={(e) => {
                            e.stopPropagation();
                            addToCart(p);
                          }}
                          className={`taptic-btn px-2.5 lg:px-3.5 py-1 lg:py-1.5 rounded-full text-[10px] lg:text-[11px] font-semibold shrink-0 cursor-pointer ${
                            outOfStock
                              ? 'bg-[#e3efff] dark:bg-slate-800 text-[#2c4f7c] dark:text-slate-400 hover:bg-[#d7e7ff]'
                              : 'bg-[#007aff] hover:bg-[#0066e0] text-white shadow-[0_4px_12px_rgba(0,122,255,0.24)] active:shadow-[0_2px_6px_rgba(0,122,255,0.3)]'
                          }`}
                        >
                          {outOfStock ? 'Habis' : 'Tambah'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Order & Checkout Panel (Always on the right matching desktop) */}
          <div className="col-span-4 bg-white dark:bg-[#0c1a33] border border-[#dcebff] dark:border-sky-900/50 rounded-2xl lg:rounded-3xl p-3.5 lg:p-5 space-y-3.5 lg:space-y-4 shadow-[0_14px_38px_rgba(14,76,160,0.09)] sticky top-20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div
                  key={`bag-${orderPopTick}`}
                  className={`w-7 h-7 rounded-lg bg-[#e6f1ff] dark:bg-blue-950/60 flex items-center justify-center text-[#007aff] dark:text-sky-400 ${orderPopTick > 0 ? 'taptic-pop' : ''}`}
                >
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <h2 className="text-base font-bold text-[#0b2545] dark:text-white">
                  Pesanan (<span key={`cnt-${orderPopTick}`} className={`inline-block tabular-nums ${orderPopTick > 0 ? 'taptic-pop' : ''}`}>{totals.itemsCount}</span>)
                </h2>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    triggerTaptic('warning');
                    setCart([]);
                  }}
                  title="Kosongkan keranjang"
                  className="taptic-btn p-1.5 rounded-full border border-[#dcebff] dark:border-slate-700 text-[#4c6b94] hover:text-rose-600 hover:border-rose-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Order Type Switcher */}
            <div className="flex items-center gap-1.5">
              {[
                { id: 'dine', label: 'Di Tempat' },
                { id: 'pickup', label: 'Ambil' },
                { id: 'delivery', label: 'Antar' },
              ].map((ot) => (
                <button
                  key={ot.id}
                  type="button"
                  onClick={() => {
                    triggerTaptic('selection');
                    setOrderType(ot.id as typeof orderType);
                  }}
                  className={`taptic-btn px-3.5 py-1.5 rounded-full text-xs font-semibold border ${
                    orderType === ot.id
                      ? 'bg-[#007aff] text-white border-[#007aff] shadow-[0_6px_14px_rgba(0,122,255,0.25)]'
                      : 'bg-[#f4f8ff] dark:bg-[#081529] text-[#1e3d6b] dark:text-slate-300 border-[#dcebff] dark:border-sky-900/50 hover:bg-[#e8f2ff] dark:hover:bg-[#102546]'
                  }`}
                >
                  {ot.label}
                </button>
              ))}
            </div>

            {cart.length === 0 ? (
              <div className="py-7 px-3 text-center space-y-2.5">
                <div className="relative w-20 h-20 rounded-full bg-gradient-to-br from-[#eaf3ff] to-[#dcebff] dark:from-blue-950/60 dark:to-sky-900/40 flex items-center justify-center mx-auto">
                  <ShoppingCart className="w-9 h-9 text-[#007aff] dark:text-sky-400" strokeWidth={2.1} />
                  <span className="absolute -top-1 right-0 w-2.5 h-1 rounded-full bg-[#007aff] -rotate-45" />
                  <span className="absolute top-2 -right-2 w-2.5 h-1 rounded-full bg-[#007aff] rotate-12" />
                </div>
                <p className="text-xs font-medium text-[#2c4a73] dark:text-slate-400 max-w-[180px] mx-auto leading-relaxed">
                  Klik produk di sebelah kiri atau scan barcode.
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5 max-h-64 overflow-y-auto pr-0.5">
                {cart.map((r) => {
                  const hasImg = isSafeImageUrl(r.product.imageUrl);
                  return (
                    <li
                      key={r.product.id}
                      className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-2.5 flex items-center gap-3"
                    >
                      <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                        {hasImg ? (
                          <img src={r.product.imageUrl} alt={r.product.name} className="w-full h-full object-cover" />
                        ) : (
                          <Package className="w-5 h-5 text-slate-300 dark:text-slate-600" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {r.product.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              triggerTaptic('warning');
                              setCart((p) => p.filter((x) => x.product.id !== r.product.id));
                            }}
                            className="taptic-btn text-slate-400 hover:text-rose-600 shrink-0"
                            aria-label="Hapus item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          {r.product.variant || r.product.unit}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <span className="text-xs font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                            {formatCurrency(r.product.sellPrice * r.qty, tenant.currency)}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateCartQty(r.product.id, 1)}
                              className="taptic-btn w-6 h-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center hover:border-[#007aff] hover:text-[#007aff]"
                              aria-label="Tambah"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-mono font-semibold tabular-nums text-slate-800 dark:text-white">
                              {String(r.qty).padStart(2, '0')}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(r.product.id, -1)}
                              className="taptic-btn w-6 h-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center hover:border-rose-400 hover:text-rose-500"
                              aria-label="Kurangi"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="space-y-2.5 pt-3 border-t border-[#e8f2ff] dark:border-sky-900/40">
              <div>
                <label className="block text-[11px] font-semibold text-[#3b5c8a] dark:text-slate-400 mb-1">
                  Pelanggan (Opsional / Wajib Tempo)
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-[#d6e7ff] dark:border-sky-800/60 bg-[#f6faff] dark:bg-[#081529] text-[#0b2545] dark:text-slate-100 focus:outline-none focus:border-[#007aff]"
                >
                  <option value="">Pelanggan Umum (Walk-in)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.segment}{c.discountPercent ? ` · disc ${c.discountPercent}%` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#3b5c8a] dark:text-slate-400 mb-1">
                    Diskon Order (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={orderDiscountPct}
                    onChange={(e) => setOrderDiscountPct(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono font-semibold tabular-nums rounded-xl border border-[#d6e7ff] dark:border-sky-800/60 bg-[#f6faff] dark:bg-[#081529] text-[#0b2545] dark:text-white focus:outline-none focus:border-[#007aff]"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1e3d6b] dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyTax}
                      onChange={(e) => {
                        triggerTaptic('selection');
                        setApplyTax(e.target.checked);
                      }}
                      className="rounded accent-[#007aff]"
                    />
                    Pajak {tenant.taxRate}%
                  </label>
                </div>
              </div>
            </div>

            {/* Order Totals Summary Bar matching pastel-blue pill */}
            <div className="space-y-2 pt-2 text-xs">
              <div
                key={`sum-${orderPopTick}`}
                className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#e6f1ff] dark:bg-blue-950/50 border border-[#cfe3ff] dark:border-sky-800/40 font-semibold text-[#0b2545] dark:text-white ${orderPopTick > 0 ? 'taptic-card-pulse' : ''}`}
              >
                <span>Item ({totals.itemsCount})</span>
                <span className="font-mono font-bold tabular-nums text-[#007aff] dark:text-sky-400">
                  {formatCurrency(totals.subtotal, tenant.currency)}
                </span>
              </div>
              {totals.discountAmount > 0 && (
                <div className="flex justify-between px-1 text-[#4c6b94] dark:text-slate-400">
                  <span>Diskon ({totals.effectiveDiscPct}%)</span>
                  <span className="font-mono font-semibold tabular-nums text-rose-500">
                    -{formatCurrency(totals.discountAmount, tenant.currency)}
                  </span>
                </div>
              )}
              {totals.taxAmount > 0 && (
                <div className="flex justify-between px-1 text-[#4c6b94] dark:text-slate-400">
                  <span>Pajak ({tenant.taxRate}%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(totals.taxAmount, tenant.currency)}</span>
                </div>
              )}
              <div className="flex justify-between px-1 text-base font-bold text-[#0b2545] dark:text-white pt-2 border-t border-[#e8f2ff] dark:border-sky-900/40">
                <span>Total Bayar</span>
                <span className="font-mono tabular-nums text-[#007aff] dark:text-sky-400">
                  {formatCurrency(totals.total, tenant.currency)}
                </span>
              </div>
            </div>

            {/* Payments Selector */}
            <div className="space-y-2.5 pt-2 border-t border-[#e8f2ff] dark:border-sky-900/40">
              <h3 className="text-xs font-bold text-[#0b2545] dark:text-white">
                Pembayaran
              </h3>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'cash', label: 'Tunai' },
                  { id: 'qris', label: 'QRIS' },
                  { id: 'transfer', label: 'Transfer' },
                  { id: 'card', label: 'Kartu' },
                  { id: 'split', label: 'Kombinasi' },
                  { id: 'credit', label: 'Tempo' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      triggerTaptic('selection');
                      setPaymentMethod(m.id as Sale['paymentMethod']);
                    }}
                    className={`taptic-btn py-2 px-2 text-xs font-semibold rounded-xl border ${
                      paymentMethod === m.id
                        ? 'bg-[#007aff] text-white border-[#007aff] shadow-[0_4px_12px_rgba(0,122,255,0.25)]'
                        : 'bg-[#f4f8ff] dark:bg-[#081529] border-[#dcebff] dark:border-sky-900/50 text-[#1e3d6b] dark:text-slate-300 hover:bg-[#e8f2ff] dark:hover:bg-[#102546]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {paymentMethod === 'cash' && (
                <div>
                  <label className="block text-[11px] font-semibold text-[#1e3d6b] dark:text-slate-300 mb-1">
                    Uang Diterima
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={cashTendered}
                    onChange={(e) => setCashTendered(e.target.value)}
                    placeholder={String(totals.total)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#dcebff] dark:border-sky-900/50 bg-[#f6faff] dark:bg-[#081529] text-[#0b2545] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007aff]/20 focus:border-[#007aff]"
                  />
                  {Number(cashTendered) > totals.total && (
                    <p className="text-xs text-[#007aff] dark:text-sky-400 font-mono font-semibold mt-1 tabular-nums">
                      Kembalian: {formatCurrency(Number(cashTendered) - totals.total, tenant.currency)}
                    </p>
                  )}
                </div>
              )}

              {paymentMethod === 'qris' && (
                <div className="space-y-2.5">
                  {hasQrisConfigured ? (
                    <>
                      <QrisDisplay
                        qrisPayload={tenant.qrisPayload}
                        qrisMerchantName={tenant.qrisMerchantName}
                        qrisImageUrl={tenant.qrisImageUrl}
                        amount={totals.total}
                        currency={tenant.currency}
                        fallbackName={tenant.name}
                        size={200}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          triggerTaptic('light');
                          setQrisModalOpen(true);
                        }}
                        className="taptic-btn-soft w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-[#dcebff] dark:border-sky-900/50 bg-[#f6faff] dark:bg-[#081529] text-xs font-semibold text-[#1e3d6b] dark:text-slate-200 hover:bg-[#e8f2ff] dark:hover:bg-[#102546]"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#007aff]" />
                        Perbesar Layar QRIS untuk Pembeli
                      </button>
                    </>
                  ) : (
                    <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-200 space-y-2">
                      <div className="flex items-start gap-2">
                        <QrCode className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>
                          QRIS toko belum dikonfigurasi. Minta Owner menambahkan string payload QRIS asli (atau URL gambar QRIS) di menu <strong>Pengaturan → Pembayaran &amp; QRIS</strong>.
                        </p>
                      </div>
                      {onOpenSettings && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Buka Pengaturan QRIS →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {paymentMethod === 'split' && (
                <div>
                  <label className="block text-[11px] font-semibold text-[#1e3d6b] dark:text-slate-300 mb-1">
                    Porsi Tunai (sisanya non-tunai)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={splitCash}
                    onChange={(e) => setSplitCash(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#dcebff] dark:border-sky-900/50 bg-[#f6faff] dark:bg-[#081529] text-[#0b2545] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007aff]/20 focus:border-[#007aff]"
                  />
                </div>
              )}

              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Catatan transaksi (opsional)"
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#dcebff] dark:border-sky-900/50 bg-[#f6faff] dark:bg-[#081529] text-[#0b2545] dark:text-white placeholder:text-[#6f8fb8] focus:outline-none focus:ring-2 focus:ring-[#007aff]/20 focus:border-[#007aff]"
              />
            </div>

            <button
              onClick={handleCheckout}
              disabled={busy || cart.length === 0}
              className="taptic-btn-soft w-full py-3 px-4 rounded-full bg-[#007aff] hover:bg-[#0066d6] text-white text-sm font-bold shadow-[0_10px_22px_rgba(0,122,255,0.28)] disabled:opacity-50 disabled:shadow-none"
            >
              {busy ? 'Memproses...' : 'Checkout'}
            </button>
          </div>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="bg-white/95 dark:bg-[#0c1a33]/95 border border-[#dcebff] dark:border-sky-900/50 rounded-3xl shadow-[0_10px_28px_rgba(14,76,165,0.06)] overflow-hidden">
          {branchSales.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">Belum ada transaksi tercatat.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="text-left font-medium px-5 py-3">Invoice</th>
                    <th className="text-left font-medium px-5 py-3">Cabang</th>
                    <th className="text-left font-medium px-5 py-3">Pelanggan</th>
                    <th className="text-left font-medium px-5 py-3">Metode</th>
                    <th className="text-left font-medium px-5 py-3">Status</th>
                    <th className="text-left font-medium px-5 py-3">Waktu</th>
                    <th className="text-right font-medium px-5 py-3">Total</th>
                    <th className="text-right font-medium px-5 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {branchSales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3 font-mono text-xs text-slate-900 dark:text-white">{s.invoiceNo}</td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{s.branchName}</td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{s.customerName || 'Umum'}</td>
                      <td className="px-5 py-3 text-xs capitalize text-slate-600 dark:text-slate-300">{s.paymentMethod}</td>
                      <td className="px-5 py-3 text-xs">
                        <span className={s.status === 'voided' ? 'text-rose-600 font-medium' : 'text-blue-700 dark:text-blue-400'}>
                          {s.status === 'completed' ? 'Selesai' : s.status === 'voided' ? 'Dibatalkan' : 'Retur'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-500 tabular-nums">{formatDateTime(s.createdAt)}</td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-white">
                        {formatCurrency(s.totalAmount, tenant.currency)}
                      </td>
                      <td className="px-5 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          onClick={() => setReceiptSale(s)}
                          className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Struk
                        </button>
                        {canVoid && s.status === 'completed' && (
                          <button
                            onClick={() => setVoidTarget(s)}
                            className="text-xs text-rose-600 hover:underline"
                          >
                            Batal
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'shift' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              {openShift ? 'Shift Kasir Aktif' : 'Buka Shift Kasir Baru'}
            </h2>
            {!openShift ? (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Masukkan saldo modal awal laci kas untuk memulai pencatatan shift di {activeBranch?.name}.
                </p>
                <input
                  type="number"
                  min={0}
                  value={openingCashInput}
                  onChange={(e) => setOpeningCashInput(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  onClick={handleOpenShift}
                  disabled={busy}
                  className="taptic-btn-soft w-full py-2.5 rounded-full bg-[#007aff] hover:bg-[#0066d6] text-white text-sm font-semibold shadow-[0_8px_18px_rgba(0,122,255,0.24)]"
                >
                  Buka Shift
                </button>
              </>
            ) : (
              <>
                <div className="space-y-2 text-xs border-y border-slate-100 dark:border-slate-800 py-4">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Modal Awal</span>
                    <span className="font-mono tabular-nums">{formatCurrency(openShift.openingCash, tenant.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Penjualan Tunai</span>
                    <span className="font-mono tabular-nums">{formatCurrency(openShift.cashSalesTotal, tenant.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Penjualan Non-Tunai</span>
                    <span className="font-mono tabular-nums">{formatCurrency(openShift.nonCashSalesTotal, tenant.currency)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-slate-900 dark:text-white pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span>Ekspektasi Kas Laci</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(openShift.openingCash + openShift.cashSalesTotal, tenant.currency)}
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Uang Fisik Akhir di Laci
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={closingCashInput}
                    onChange={(e) => setClosingCashInput(e.target.value)}
                    placeholder="Hitung kas fisik"
                    className="w-full px-3 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <button
                  onClick={handleCloseShift}
                  disabled={busy}
                  className="taptic-btn-soft w-full py-2.5 rounded-full bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500"
                >
                  Tutup &amp; Rekap Shift
                </button>
              </>
            )}
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Riwayat Rekap Kas</h2>
            </div>
            {cashShifts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">Belum ada riwayat shift kasir.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                      <th className="text-left font-medium px-5 py-3">Kasir</th>
                      <th className="text-left font-medium px-5 py-3">Status</th>
                      <th className="text-right font-medium px-5 py-3">Tunai</th>
                      <th className="text-right font-medium px-5 py-3">Non-Tunai</th>
                      <th className="text-right font-medium px-5 py-3">Selisih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {cashShifts.map((sh) => (
                      <tr key={sh.id}>
                        <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">
                          {sh.cashierName} · {sh.branchName}
                        </td>
                        <td className="px-5 py-3">{sh.status === 'open' ? 'Terbuka' : 'Ditutup'}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums">{formatCurrency(sh.cashSalesTotal, tenant.currency)}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums">{formatCurrency(sh.nonCashSalesTotal, tenant.currency)}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums">
                          {sh.variance !== undefined ? formatCurrency(sh.variance, tenant.currency) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {receiptSale && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-sm w-full overflow-hidden">
            <div id="pv2-print-receipt" className="p-6 text-slate-900 bg-white">
              <div className="text-center border-b border-dashed border-slate-300 pb-3 mb-3">
                <p className="text-base font-bold">{tenant.name}</p>
                <p className="text-xs text-slate-600">{receiptSale.branchName}</p>
                {tenant.address && <p className="text-[11px] text-slate-500">{tenant.address}</p>}
                <p className="text-[11px] font-mono text-slate-500 mt-1">{receiptSale.invoiceNo}</p>
                <p className="text-[11px] text-slate-500">{formatDateTime(receiptSale.createdAt)}</p>
              </div>
              <ul className="space-y-1.5 text-xs border-b border-dashed border-slate-300 pb-3 mb-3">
                {receiptSale.items.map((it, i) => (
                  <li key={`${it.productId}-${i}`} className="flex justify-between gap-2">
                    <div>
                      <p className="font-medium">{it.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {it.qty} × {formatCurrency(it.unitPrice, tenant.currency)}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums">{formatCurrency(it.lineTotal, tenant.currency)}</span>
                  </li>
                ))}
              </ul>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between"><span>Subtotal</span><span className="font-mono tabular-nums">{formatCurrency(receiptSale.subtotal, tenant.currency)}</span></div>
                {(receiptSale.discountAmount || 0) > 0 && (
                  <div className="flex justify-between"><span>Diskon</span><span className="font-mono tabular-nums">-{formatCurrency(receiptSale.discountAmount || 0, tenant.currency)}</span></div>
                )}
                {(receiptSale.taxAmount || 0) > 0 && (
                  <div className="flex justify-between"><span>Pajak</span><span className="font-mono tabular-nums">{formatCurrency(receiptSale.taxAmount || 0, tenant.currency)}</span></div>
                )}
                <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200">
                  <span>TOTAL</span>
                  <span className="font-mono tabular-nums">{formatCurrency(receiptSale.totalAmount, tenant.currency)}</span>
                </div>
                <div className="flex justify-between text-[11px] text-slate-600 pt-1">
                  <span className="capitalize">Bayar ({receiptSale.paymentMethod})</span>
                  <span className="font-mono tabular-nums">{formatCurrency(receiptSale.paidAmount, tenant.currency)}</span>
                </div>
                {(receiptSale.changeAmount || 0) > 0 && (
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>Kembalian</span>
                    <span className="font-mono tabular-nums">{formatCurrency(receiptSale.changeAmount || 0, tenant.currency)}</span>
                  </div>
                )}
              </div>
              <p className="text-center text-[11px] text-slate-500 mt-4 pt-3 border-t border-dashed border-slate-300">
                {tenant.receiptFooter || 'Terima kasih atas kunjungan Anda.'}
              </p>
            </div>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50 dark:bg-slate-950">
              <button
                onClick={() => {
                  triggerTaptic('light');
                  window.print();
                }}
                className="taptic-btn inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#007aff] hover:bg-[#0066d6] text-white text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak Struk
              </button>
              <button
                onClick={() => {
                  triggerTaptic('selection');
                  setReceiptSale(null);
                }}
                className="taptic-btn px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Void Authorization Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-600">
              <RotateCcw className="w-5 h-5" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Otorisasi Pembatalan Transaksi
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Invoice <span className="font-mono font-medium">{voidTarget.invoiceNo}</span> sebesar {formatCurrency(voidTarget.totalAmount, tenant.currency)} akan ditandai dibatalkan.
            </p>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Alasan pembatalan (wajib diisi)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setVoidTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Batal
              </button>
              <button
                onClick={handleConfirmVoid}
                disabled={busy || !voidReason.trim()}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-rose-600 text-white disabled:opacity-50"
              >
                Konfirmasi Batalkan
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Customer-Facing QRIS Scan Modal */}
      {qrisModalOpen && hasQrisConfigured && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Pindai QRIS untuk Membayar
              </h3>
              <button
                type="button"
                onClick={() => setQrisModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
                aria-label="Tutup QRIS"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <QrisDisplay
              qrisPayload={tenant.qrisPayload}
              qrisMerchantName={tenant.qrisMerchantName}
              qrisImageUrl={tenant.qrisImageUrl}
              amount={totals.total}
              currency={tenant.currency}
              fallbackName={tenant.name}
              size={280}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerTaptic('selection');
                  setQrisModalOpen(false);
                }}
                className="taptic-btn flex-1 py-2.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={busy || cart.length === 0}
                onClick={async () => {
                  triggerTaptic('light');
                  setQrisModalOpen(false);
                  await handleCheckout();
                }}
                className="taptic-btn-soft flex-1 py-2.5 text-xs font-semibold rounded-lg bg-[#007aff] hover:bg-[#0066d6] text-white disabled:opacity-50"
              >
                Pembayaran Diterima
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
