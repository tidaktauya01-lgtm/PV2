import React, { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { logAudit, updateTenantDoc, upsertTenantDoc } from '../services/firestoreService';
import { formatCurrency, formatDate, makeId } from '../lib/permissions';
import { Account, JournalEntry, Tenant, TenantMember } from '../types/retail';

interface Props {
  tenant: Tenant;
  member: TenantMember;
  accounts: Account[];
  journalEntries: JournalEntry[];
  onRefresh: () => Promise<void>;
}

export function AccountingModule({ tenant, member, accounts, journalEntries, onRefresh }: Props) {
  const [tab, setTab] = useState<'pnl' | 'balance' | 'journal' | 'coa'>('pnl');
  const [expenseModal, setExpenseModal] = useState(false);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expSourceCode, setExpSourceCode] = useState('1101');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const summary = useMemo(() => {
    const byType = (t: Account['type']) => accounts.filter((a) => a.type === t);
    const totalAssets = byType('asset').reduce((a, b) => a + b.balance, 0);
    const totalLiabilities = byType('liability').reduce((a, b) => a + b.balance, 0);
    const totalEquity = byType('equity').reduce((a, b) => a + b.balance, 0);
    const totalRevenue = byType('revenue').reduce((a, b) => a + b.balance, 0);
    const cogs = accounts.find((a) => a.code === '5101')?.balance || 0;
    const opex = byType('expense')
      .filter((a) => a.code !== '5101')
      .reduce((a, b) => a + b.balance, 0);
    const grossProfit = totalRevenue - cogs;
    const netIncome = grossProfit - opex;
    return { totalAssets, totalLiabilities, totalEquity, totalRevenue, cogs, opex, grossProfit, netIncome };
  }, [accounts]);

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.max(0, Number(expAmount) || 0);
    if (!expDesc.trim() || amount <= 0) return;
    const opexAcc = accounts.find((a) => a.code === '6101');
    const srcAcc = accounts.find((a) => a.code === expSourceCode);
    if (!opexAcc || !srcAcc) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const je: JournalEntry = {
        id: makeId('je'),
        entryNo: `EXP-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
        date: now.slice(0, 10),
        description: expDesc.trim(),
        source: 'expense',
        totalDebit: amount,
        totalCredit: amount,
        lines: [
          { accountId: opexAcc.id, accountCode: opexAcc.code, accountName: opexAcc.name, debit: amount, credit: 0 },
          { accountId: srcAcc.id, accountCode: srcAcc.code, accountName: srcAcc.name, debit: 0, credit: amount },
        ],
        createdByUid: member.uid,
        createdByName: member.displayName,
        createdAt: now,
      };
      await upsertTenantDoc(tenant.id, 'journalEntries', je);
      await updateTenantDoc(tenant.id, 'accounts', opexAcc.id, { balance: opexAcc.balance + amount, updatedAt: now });
      await updateTenantDoc(tenant.id, 'accounts', srcAcc.id, { balance: srcAcc.balance - amount, updatedAt: now });
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'EXPENSE_RECORDED', 'accounting', `Pengeluaran operasional: ${je.description} (${amount}).`, je.id);
      setExpDesc('');
      setExpAmount('');
      setExpenseModal(false);
      setFeedback('Pengeluaran operasional dan jurnal otomatis berhasil dicatat.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Akuntansi & Keuangan
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Pencatatan double-entry terintegrasi otomatis dari POS, pembelian, dan pengeluaran
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            {[
              { id: 'pnl', label: 'Laba Rugi' },
              { id: 'balance', label: 'Neraca' },
              { id: 'journal', label: 'Jurnal Umum' },
              { id: 'coa', label: 'Akun (CoA)' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  tab === t.id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button onClick={() => setExpenseModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium whitespace-nowrap">
            <Plus className="w-4 h-4" />
            Catat Pengeluaran
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300">{feedback}</div>
      )}

      {tab === 'pnl' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-3">
            Laporan Laba Rugi (Akumulasi)
          </h2>
          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Pendapatan Penjualan (4101)</span>
              <span className="font-mono tabular-nums font-medium">{formatCurrency(summary.totalRevenue, tenant.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Harga Pokok Penjualan (5101)</span>
              <span className="font-mono tabular-nums text-rose-600">-{formatCurrency(summary.cogs, tenant.currency)}</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800 font-semibold">
              <span>Laba Kotor</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.grossProfit, tenant.currency)}</span>
            </div>
            <div className="flex justify-between pt-2">
              <span className="text-slate-600 dark:text-slate-400">Beban Operasional (6101)</span>
              <span className="font-mono tabular-nums text-rose-600">-{formatCurrency(summary.opex, tenant.currency)}</span>
            </div>
            <div className="flex justify-between pt-3 border-t border-slate-300 dark:border-slate-700 text-base font-semibold text-slate-900 dark:text-white">
              <span>Laba / (Rugi) Bersih</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.netIncome, tenant.currency)}</span>
            </div>
          </div>
        </div>
      )}

      {tab === 'balance' && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h2 className="text-sm font-semibold border-b border-slate-200 dark:border-slate-800 pb-2">Aset</h2>
            {accounts.filter((a) => a.type === 'asset').map((a) => (
              <div key={a.id} className="flex justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300"><span className="font-mono mr-2">{a.code}</span>{a.name}</span>
                <span className="font-mono tabular-nums">{formatCurrency(a.balance, tenant.currency)}</span>
              </div>
            ))}
            <div className="flex justify-between text-sm font-semibold pt-2 border-t border-slate-200 dark:border-slate-800">
              <span>Total Aset</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.totalAssets, tenant.currency)}</span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
            <h2 className="text-sm font-semibold border-b border-slate-200 dark:border-slate-800 pb-2">Liabilitas & Ekuitas</h2>
            {accounts.filter((a) => a.type === 'liability' || a.type === 'equity').map((a) => (
              <div key={a.id} className="flex justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300"><span className="font-mono mr-2">{a.code}</span>{a.name}</span>
                <span className="font-mono tabular-nums">{formatCurrency(a.balance, tenant.currency)}</span>
              </div>
            ))}
            <div className="flex justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-300">Laba Berjalan</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.netIncome, tenant.currency)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold pt-2 border-t border-slate-200 dark:border-slate-800">
              <span>Total Pasiva</span>
              <span className="font-mono tabular-nums">{formatCurrency(summary.totalLiabilities + summary.totalEquity + summary.netIncome, tenant.currency)}</span>
            </div>
          </div>
        </div>
      )}

      {tab === 'journal' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {journalEntries.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">Belum ada jurnal umum tercatat.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="text-left font-medium px-5 py-3">No. Jurnal</th>
                    <th className="text-left font-medium px-5 py-3">Tanggal</th>
                    <th className="text-left font-medium px-5 py-3">Deskripsi</th>
                    <th className="text-left font-medium px-5 py-3">Sumber</th>
                    <th className="text-right font-medium px-5 py-3">Debit</th>
                    <th className="text-right font-medium px-5 py-3">Kredit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {journalEntries.map((je) => (
                    <tr key={je.id}>
                      <td className="px-5 py-3 font-mono">{je.entryNo}</td>
                      <td className="px-5 py-3 tabular-nums text-slate-500">{formatDate(je.date)}</td>
                      <td className="px-5 py-3 text-slate-900 dark:text-white">{je.description}</td>
                      <td className="px-5 py-3 uppercase text-[11px] text-slate-500">{je.source}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">{formatCurrency(je.totalDebit, tenant.currency)}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">{formatCurrency(je.totalCredit, tenant.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'coa' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="text-left font-medium px-5 py-3">Kode</th>
                  <th className="text-left font-medium px-5 py-3">Nama Akun</th>
                  <th className="text-left font-medium px-5 py-3">Kelompok</th>
                  <th className="text-right font-medium px-5 py-3">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {[...accounts].sort((a, b) => a.code.localeCompare(b.code)).map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3 font-mono text-xs">{a.code}</td>
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{a.name}</td>
                    <td className="px-5 py-3 text-xs capitalize text-slate-500">{a.type}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(a.balance, tenant.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {expenseModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleRecordExpense} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-3">
            <div className="flex justify-between"><h3 className="text-base font-semibold">Catat Pengeluaran Operasional</h3><button type="button" onClick={() => setExpenseModal(false)}><X className="w-4 h-4" /></button></div>
            <input required placeholder="Deskripsi (misal: Listrik, Sewa, Gaji)" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input required type="number" min={1} placeholder="Nominal" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <select value={expSourceCode} onChange={(e) => setExpSourceCode(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="1101">Dari Kas Laci / Tunai (1101)</option>
              <option value="1102">Dari Kas Bank & Non-Tunai (1102)</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExpenseModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white">Simpan Jurnal</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
