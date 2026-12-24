import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bot, Download, Send } from 'lucide-react';
import { auth } from '../lib/firebase';
import { downloadCsv, formatCurrency } from '../lib/permissions';
import {
  Account,
  Branch,
  Customer,
  Product,
  Sale,
  Supplier,
  Tenant,
  TenantMember,
} from '../types/retail';

interface BiProps {
  tenant: Tenant;
  branches: Branch[];
  products: Product[];
  sales: Sale[];
  customers: Customer[];
}

export function BiModule({ tenant, branches, products, sales, customers }: BiProps) {
  const completed = useMemo(() => sales.filter((s) => s.status === 'completed'), [sales]);

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of completed) {
      for (const it of s.items) {
        const prod = products.find((p) => p.id === it.productId);
        const cat = prod?.categoryName || 'Umum';
        map.set(cat, (map.get(cat) || 0) + it.lineTotal);
      }
    }
    return Array.from(map.entries()).map(([category, revenue]) => ({ category, revenue }));
  }, [completed, products]);

  const inventoryValue = useMemo(
    () => products.reduce((acc, p) => acc + p.costPrice * p.totalStock, 0),
    [products],
  );

  const avgOrder = completed.length
    ? completed.reduce((acc, s) => acc + s.totalAmount, 0) / completed.length
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Business Intelligence
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Analisis penjualan, nilai persediaan, kategori, dan rata-rata transaksi
          </p>
        </div>
        <button
          onClick={() =>
            downloadCsv(
              `laporan-penjualan-${tenant.slug}.csv`,
              ['Invoice', 'Tanggal', 'Cabang', 'Metode', 'Total'],
              completed.map((s) => [s.invoiceNo, s.createdAt, s.branchName || '', s.paymentMethod, s.totalAmount]),
            )
          }
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium self-start"
        >
          <Download className="w-3.5 h-3.5" />
          Export Laporan CSV
        </button>
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Rata-Rata Transaksi</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-2">{formatCurrency(avgOrder, tenant.currency)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Nilai Persediaan (HPP)</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-2">{formatCurrency(inventoryValue, tenant.currency)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Pelanggan Aktif</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-2">{customers.length}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500">Cabang Terintegrasi</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-2">{branches.length}</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <h2 className="text-sm font-semibold mb-4">Pendapatan per Kategori Produk</h2>
        {byCategory.length === 0 ? (
          <p className="text-sm text-slate-500 py-10 text-center">Belum ada transaksi kategori yang dapat dianalisis.</p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byCategory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" strokeOpacity={0.4} vertical={false} />
                <XAxis dataKey="category" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={70} />
                <Tooltip formatter={(v) => [formatCurrency(Number(v || 0), tenant.currency), 'Pendapatan']} />
                <Bar dataKey="revenue" fill="#0891B2" radius={[4, 4, 0, 0]} barSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

interface AiProps {
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  products: Product[];
  sales: Sale[];
  customers: Customer[];
  suppliers: Supplier[];
  accounts: Account[];
  activeBranchId: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

const QUICK_PROMPTS = [
  'Ringkas performa penjualan dan laba perusahaan saat ini.',
  'Produk mana yang stoknya menipis dan perlu segera restok?',
  'Bagaimana kondisi piutang pelanggan dan utang supplier kami?',
  'Berikan 3 rekomendasi operasional berdasarkan data cabang.',
];

export function AiAssistantModule({
  tenant,
  member,
  branches,
  products,
  sales,
  customers,
  suppliers,
  accounts,
  activeBranchId,
}: AiProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const buildSnapshot = () => {
    const scopedSales = sales.filter(
      (s) => s.status === 'completed' && (activeBranchId === 'all' || s.branchId === activeBranchId),
    );
    const totalSalesRevenue = scopedSales.reduce((acc, s) => acc + s.totalAmount, 0);
    const cogs = scopedSales.reduce(
      (acc, s) => acc + s.items.reduce((ia, it) => ia + (it.costPrice || 0) * it.qty, 0),
      0,
    );
    const totalExpenses = accounts
      .filter((a) => a.type === 'expense' && a.code !== '5101')
      .reduce((acc, a) => acc + a.balance, 0);

    const lowStock = products.filter((p) => {
      const qty = activeBranchId === 'all' ? p.totalStock : p.branchStock?.[activeBranchId] ?? 0;
      return qty <= p.minStock;
    });

    const prodMap = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const s of scopedSales) {
      for (const it of s.items) {
        const cur = prodMap.get(it.productId) || { name: it.name, qty: 0, revenue: 0 };
        cur.qty += it.qty;
        cur.revenue += it.lineTotal;
        prodMap.set(it.productId, cur);
      }
    }

    return {
      totalSalesRevenue,
      totalTransactions: scopedSales.length,
      totalExpenses,
      estimatedProfit: totalSalesRevenue - cogs - totalExpenses,
      productCount: products.length,
      lowStockCount: lowStock.length,
      lowStockItems: lowStock.slice(0, 15).map((p) => `${p.name} (sisa ${p.totalStock}, min ${p.minStock})`),
      topProducts: Array.from(prodMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
      branchPerformance: branches.map((b) => {
        const bs = sales.filter((s) => s.status === 'completed' && s.branchId === b.id);
        return {
          name: b.name,
          revenue: bs.reduce((a, s) => a + s.totalAmount, 0),
          transactions: bs.length,
        };
      }),
      receivablesTotal: customers.reduce((a, c) => a + c.receivableBalance, 0),
      payablesTotal: suppliers.reduce((a, s) => a + s.payableBalance, 0),
      customerCount: customers.length,
      supplierCount: suppliers.length,
      currency: tenant.currency,
    };
  };

  const ask = async (promptText: string) => {
    const q = promptText.trim();
    if (!q || busy) return;
    setBusy(true);
    setError('');
    setInput('');
    const nextHistory: ChatMessage[] = [...messages, { role: 'user', text: q }];
    setMessages(nextHistory);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
      }

      const res = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          question: q,
          tenantName: tenant.name,
          roleName: member.roleName,
          branchScopeLabel:
            activeBranchId === 'all'
              ? 'Seluruh Cabang'
              : branches.find((b) => b.id === activeBranchId)?.name || 'Cabang Terpilih',
          contextSummary: buildSnapshot(),
          history: messages.slice(-8),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mendapatkan jawaban dari AI Assistant.');
      }

      setMessages([...nextHistory, { role: 'assistant', text: data.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungi server AI.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          AI Business Assistant
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Terbatas pada data {tenant.name} sesuai hak akses {member.roleName} · Tidak mengarang angka di luar catatan aktual
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col min-h-[460px]">
        <div className="flex-1 p-6 space-y-4 overflow-y-auto max-h-[520px]">
          {messages.length === 0 ? (
            <div className="py-8 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-[#0B1120] to-blue-600 text-white flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Tanyakan insight bisnis Anda
                  </h2>
                  <p className="text-xs text-slate-500">
                    Jawaban disusun langsung dari ringkasan penjualan, stok, cabang, dan keuangan aktual tenant Anda.
                  </p>
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => ask(qp)}
                    className="text-left p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {qp}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div
                key={idx}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-slate-900 dark:bg-blue-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))
          )}
          {busy && (
            <div className="text-xs text-slate-500">Menganalisis data perusahaan Anda...</div>
          )}
        </div>

        {error && (
          <div className="mx-6 mb-3 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tulis pertanyaan tentang penjualan, stok, laba, atau cabang..."
            className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-sm font-medium disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            Kirim
          </button>
        </form>
      </div>
    </div>
  );
}
