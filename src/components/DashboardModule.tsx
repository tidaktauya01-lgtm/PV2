import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, PackagePlus, ShoppingCart } from 'lucide-react';
import { formatCurrency, formatDateTime } from '../lib/permissions';
import {
  Account,
  Branch,
  CashShift,
  Customer,
  JournalEntry,
  ModuleKey,
  Product,
  Sale,
  StockMovement,
  Tenant,
  TenantMember,
} from '../types/retail';

interface Props {
  tenant: Tenant;
  member: TenantMember | null;
  branches: Branch[];
  products: Product[];
  sales: Sale[];
  cashShifts: CashShift[];
  customers: Customer[];
  accounts: Account[];
  journalEntries: JournalEntry[];
  stockMovements: StockMovement[];
  activeBranchId: string;
  onNavigate: (module: ModuleKey) => void;
  onSeedCatalog: () => void;
  seeding: boolean;
}

export function DashboardModule({
  tenant,
  member,
  branches,
  products,
  sales,
  cashShifts,
  customers,
  accounts,
  journalEntries,
  stockMovements,
  activeBranchId,
  onNavigate,
  onSeedCatalog,
  seeding,
}: Props) {
  const roleId = member?.roleId || 'owner';
  const currency = tenant.currency;

  const scopedSales = useMemo(
    () =>
      sales.filter(
        (s) =>
          s.status === 'completed' &&
          (activeBranchId === 'all' || s.branchId === activeBranchId),
      ),
    [sales, activeBranchId],
  );

  const metrics = useMemo(() => {
    const revenue = scopedSales.reduce((acc, s) => acc + s.totalAmount, 0);
    const txCount = scopedSales.length;
    const cogs = scopedSales.reduce(
      (acc, s) => acc + s.items.reduce((ia, it) => ia + (it.costPrice || 0) * it.qty, 0),
      0,
    );
    const expenses = accounts
      .filter((a) => a.type === 'expense' && a.code !== '5101')
      .reduce((acc, a) => acc + a.balance, 0);
    const netProfit = revenue - cogs - expenses;
    const lowStock = products.filter((p) => {
      const qty = activeBranchId === 'all' ? p.totalStock : p.branchStock?.[activeBranchId] ?? 0;
      return qty <= p.minStock;
    });
    const receivables = customers.reduce((acc, c) => acc + (c.receivableBalance || 0), 0);
    const cashBalance = accounts
      .filter((a) => a.code === '1101' || a.code === '1102')
      .reduce((acc, a) => acc + a.balance, 0);
    return { revenue, txCount, cogs, expenses, netProfit, lowStock, receivables, cashBalance };
  }, [scopedSales, accounts, products, customers, activeBranchId]);

  const dailySeries = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000);
      const key = d.toISOString().slice(0, 10);
      map.set(key, 0);
    }
    for (const s of scopedSales) {
      const day = s.createdAt.slice(0, 10);
      if (map.has(day)) {
        map.set(day, (map.get(day) || 0) + s.totalAmount);
      }
    }
    return Array.from(map.entries()).map(([date, total]) => ({
      day: date.slice(5),
      total,
    }));
  }, [scopedSales]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const s of scopedSales) {
      for (const it of s.items) {
        const cur = map.get(it.productId) || { name: it.name, qty: 0, revenue: 0 };
        cur.qty += it.qty;
        cur.revenue += it.lineTotal;
        map.set(it.productId, cur);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [scopedSales]);

  const branchPerf = useMemo(() => {
    return branches.map((b) => {
      const bSales = sales.filter((s) => s.status === 'completed' && s.branchId === b.id);
      return {
        name: b.name,
        revenue: bSales.reduce((acc, s) => acc + s.totalAmount, 0),
        tx: bSales.length,
      };
    });
  }, [branches, sales]);

  const openShift = cashShifts.find(
    (sh) => sh.status === 'open' && sh.cashierUid === member?.uid,
  );

  // Role-specific KPI strip
  const kpiCards = (() => {
    if (roleId === 'cashier') {
      const mySales = scopedSales.filter((s) => s.cashierUid === member?.uid);
      const myTotal = mySales.reduce((a, b) => a + b.totalAmount, 0);
      return [
        { label: 'Transaksi Anda', value: String(mySales.length), sub: 'Status selesai' },
        { label: 'Total Penjualan Anda', value: formatCurrency(myTotal, currency), sub: 'Cabang aktif' },
        { label: 'Status Shift Kasir', value: openShift ? 'Terbuka' : 'Belum Dibuka', sub: openShift ? `Modal ${formatCurrency(openShift.openingCash, currency)}` : 'Buka di modul POS' },
        { label: 'Produk Tersedia', value: String(products.length), sub: 'Siap dijual di kasir' },
      ];
    }
    if (roleId === 'warehouse') {
      return [
        { label: 'Total SKU Aktif', value: String(products.length), sub: 'Katalog perusahaan' },
        { label: 'Stok Menipis', value: String(metrics.lowStock.length), sub: 'Di bawah batas minimum' },
        { label: 'Pergerakan Tercatat', value: String(stockMovements.length), sub: 'Riwayat kartu stok' },
        { label: 'Cabang Terkelola', value: String(branches.length), sub: 'Outlet & gudang' },
      ];
    }
    if (roleId === 'finance') {
      return [
        { label: 'Kas & Bank', value: formatCurrency(metrics.cashBalance, currency), sub: 'Akun 1101 & 1102' },
        { label: 'Pendapatan Penjualan', value: formatCurrency(metrics.revenue, currency), sub: `${metrics.txCount} transaksi` },
        { label: 'Piutang Pelanggan', value: formatCurrency(metrics.receivables, currency), sub: 'Tagihan berjalan' },
        { label: 'Jurnal Tercatat', value: String(journalEntries.length), sub: 'Buku besar seimbang' },
      ];
    }
    return [
      { label: 'Total Penjualan', value: formatCurrency(metrics.revenue, currency), sub: `${metrics.txCount} transaksi selesai` },
      { label: 'Estimasi Laba Bersih', value: formatCurrency(metrics.netProfit, currency), sub: `HPP ${formatCurrency(metrics.cogs, currency)}` },
      { label: 'Stok Menipis', value: String(metrics.lowStock.length), sub: `Dari ${products.length} produk terdaftar` },
      { label: 'Total Pengeluaran', value: formatCurrency(metrics.expenses, currency), sub: `Piutang ${formatCurrency(metrics.receivables, currency)}` },
    ];
  })();

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {member?.roleName || 'Owner'} · {activeBranchId === 'all' ? 'Seluruh Cabang' : branches.find((b) => b.id === activeBranchId)?.name || 'Cabang'}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white mt-0.5">
            Ringkasan {tenant.name}
          </h1>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          {products.length === 0 && ['owner', 'super_admin', 'manager', 'warehouse'].includes(roleId) && (
            <button
              onClick={onSeedCatalog}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <PackagePlus className="w-4 h-4" />
              {seeding ? 'Menambahkan...' : 'Isi Katalog Awal (4 Produk)'}
            </button>
          )}
          {['owner', 'super_admin', 'manager', 'admin', 'cashier'].includes(roleId) && (
            <button
              onClick={() => onNavigate('pos')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#0B1120] to-blue-700 text-white text-sm font-medium hover:from-slate-900 hover:to-blue-600 transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingCart className="w-4 h-4" />
              Buka Point of Sale
            </button>
          )}
        </div>
      </div>

      {/* KPI Grid (Single Elevation Hairline Borders) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className="text-2xl font-semibold tabular-nums tracking-tight text-slate-900 dark:text-white mt-2 truncate">
              {kpi.value}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Tren Penjualan 7 Hari Terakhir
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Berdasarkan transaksi selesai yang tersimpan
              </p>
            </div>
            <button
              onClick={() => onNavigate('bi')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Analisis lengkap
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="pv2RevGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0891B2" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0891B2" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" strokeOpacity={0.4} vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={62} />
                <Tooltip
                  formatter={(v) => [formatCurrency(Number(v || 0), currency), 'Penjualan']}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #CBD5E1',
                    fontSize: '12px',
                  }}
                />
                <Area type="monotone" dataKey="total" stroke="#0891B2" strokeWidth={2} fill="url(#pv2RevGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="mb-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Performa Cabang
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Perbandingan omzet per lokasi
            </p>
          </div>
          {branchPerf.length === 0 ? (
            <p className="text-xs text-slate-500 py-10 text-center">Belum ada data cabang.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={branchPerf} layout="vertical" margin={{ left: 0, right: 16 }}>
                  <XAxis type="number" hide />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={96}
                    tick={{ fontSize: 12, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(v) => [formatCurrency(Number(v || 0), currency), 'Omzet']}
                    contentStyle={{ borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12px' }}
                  />
                  <Bar dataKey="revenue" fill="#2563EB" radius={[0, 4, 4, 0]} barSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Tables Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Produk Terlaris</h2>
            <button
              onClick={() => onNavigate('products')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Kelola produk
            </button>
          </div>
          {topProducts.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Belum ada penjualan yang tercatat. Mulai transaksi pertama Anda di modul Point of Sale.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="text-left font-medium px-6 py-3">Produk</th>
                    <th className="text-right font-medium px-6 py-3">Terjual</th>
                    <th className="text-right font-medium px-6 py-3">Pendapatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topProducts.map((p) => (
                    <tr key={p.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-6 py-3 font-medium text-slate-900 dark:text-slate-100">{p.name}</td>
                      <td className="px-6 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">{p.qty}</td>
                      <td className="px-6 py-3 text-right tabular-nums font-mono text-xs text-slate-900 dark:text-white">
                        {formatCurrency(p.revenue, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Peringatan Stok Menipis</h2>
            <button
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Inventaris
            </button>
          </div>
          {metrics.lowStock.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Semua stok berada di atas batas minimum yang ditentukan.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {metrics.lowStock.slice(0, 6).map((p) => {
                const qty = activeBranchId === 'all' ? p.totalStock : p.branchStock?.[activeBranchId] ?? 0;
                return (
                  <li key={p.id} className="px-6 py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{p.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {p.sku} · Min {p.minStock} {p.unit}
                      </p>
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
                      Sisa {qty} {p.unit}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Recent Sales Feed */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Transaksi Terbaru</h2>
        </div>
        {scopedSales.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Belum ada riwayat transaksi.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="text-left font-medium px-6 py-3">Invoice</th>
                  <th className="text-left font-medium px-6 py-3">Cabang</th>
                  <th className="text-left font-medium px-6 py-3">Kasir</th>
                  <th className="text-left font-medium px-6 py-3">Pembayaran</th>
                  <th className="text-left font-medium px-6 py-3">Waktu</th>
                  <th className="text-right font-medium px-6 py-3">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedSales.slice(0, 6).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-6 py-3 font-mono text-xs text-slate-900 dark:text-white">{s.invoiceNo}</td>
                    <td className="px-6 py-3 text-slate-600 dark:text-slate-300">{s.branchName || '—'}</td>
                    <td className="px-6 py-3 text-slate-600 dark:text-slate-300">{s.cashierName || '—'}</td>
                    <td className="px-6 py-3 text-slate-600 dark:text-slate-300 capitalize">{s.paymentMethod}</td>
                    <td className="px-6 py-3 text-xs text-slate-500 tabular-nums">{formatDateTime(s.createdAt)}</td>
                    <td className="px-6 py-3 text-right font-mono text-xs font-medium text-slate-900 dark:text-white tabular-nums">
                      {formatCurrency(s.totalAmount, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
