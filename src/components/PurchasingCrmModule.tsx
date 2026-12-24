import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { logAudit, updateTenantDoc, upsertTenantDoc } from '../services/firestoreService';
import { formatCurrency, formatDateTime, makeId } from '../lib/permissions';
import {
  Account,
  Branch,
  Customer,
  JournalEntry,
  Product,
  PurchaseOrder,
  StockMovement,
  Supplier,
  Tenant,
  TenantMember,
} from '../types/retail';

interface PurchasingProps {
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  accounts: Account[];
  onRefresh: () => Promise<void>;
}

export function PurchasingModule({
  tenant,
  member,
  branches,
  products,
  suppliers,
  purchaseOrders,
  accounts,
  onRefresh,
}: PurchasingProps) {
  const [tab, setTab] = useState<'po' | 'suppliers'>('po');
  const [supModal, setSupModal] = useState(false);
  const [poModal, setPoModal] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', contactName: '', phone: '', email: '', address: '' });
  const [poForm, setPoForm] = useState({
    supplierId: '',
    branchId: branches[0]?.id || 'br_main',
    productId: '',
    qty: '10',
    unitCost: '0',
    note: '',
  });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const sup: Supplier = {
        id: makeId('sup'),
        code: `SUP-${Math.floor(100 + Math.random() * 900)}`,
        name: supForm.name.trim(),
        contactName: supForm.contactName.trim(),
        phone: supForm.phone.trim(),
        email: supForm.email.trim(),
        address: supForm.address.trim(),
        payableBalance: 0,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'suppliers', sup);
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'SUPPLIER_CREATED', 'purchasing', `Menambah supplier ${sup.name}.`, sup.id);
      setSupForm({ name: '', contactName: '', phone: '', email: '', address: '' });
      setSupModal(false);
      setFeedback('Supplier berhasil ditambahkan.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === (poForm.supplierId || suppliers[0]?.id));
    const prod = products.find((p) => p.id === (poForm.productId || products[0]?.id));
    const br = branches.find((b) => b.id === poForm.branchId);
    if (!sup || !prod) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const qty = Math.max(1, Number(poForm.qty) || 1);
      const unitCost = Math.max(0, Number(poForm.unitCost) || prod.costPrice);
      const total = qty * unitCost;
      const po: PurchaseOrder = {
        id: makeId('po'),
        poNumber: `PO-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`,
        supplierId: sup.id,
        supplierName: sup.name,
        branchId: poForm.branchId,
        branchName: br?.name || '',
        items: [{ productId: prod.id, sku: prod.sku, name: prod.name, qty, unitCost, lineTotal: total }],
        itemsCount: qty,
        totalAmount: total,
        paidAmount: 0,
        paymentStatus: 'unpaid',
        status: 'ordered',
        ...(poForm.note.trim() ? { note: poForm.note.trim() } : {}),
        createdByUid: member.uid,
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'purchaseOrders', po);
      setPoModal(false);
      setFeedback(`Purchase Order ${po.poNumber} berhasil dibuat.`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleReceivePO = async (po: PurchaseOrder) => {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await updateTenantDoc(tenant.id, 'purchaseOrders', po.id, {
        status: 'received',
        updatedAt: now,
      });

      for (const it of po.items) {
        const prod = products.find((p) => p.id === it.productId);
        if (!prod) continue;
        const before = prod.branchStock?.[po.branchId] ?? 0;
        const after = before + it.qty;
        const nextMap = { ...prod.branchStock, [po.branchId]: after };
        const nextTotal = Object.values(nextMap).reduce((a, b) => a + b, 0);
        await updateTenantDoc(tenant.id, 'products', prod.id, {
          branchStock: nextMap,
          totalStock: nextTotal,
          updatedAt: now,
        });
        const mv: StockMovement = {
          id: makeId('mov'),
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          branchId: po.branchId,
          branchName: po.branchName || '',
          type: 'purchase',
          qtyChange: it.qty,
          stockBefore: before,
          stockAfter: after,
          referenceId: po.id,
          note: `Penerimaan ${po.poNumber}`,
          createdByUid: member.uid,
          createdByName: member.displayName,
          createdAt: now,
        };
        await upsertTenantDoc(tenant.id, 'stockMovements', mv);
      }

      const sup = suppliers.find((s) => s.id === po.supplierId);
      if (sup) {
        await updateTenantDoc(tenant.id, 'suppliers', sup.id, {
          payableBalance: sup.payableBalance + po.totalAmount,
          updatedAt: now,
        });
      }

      const invAcc = accounts.find((a) => a.code === '1201');
      const apAcc = accounts.find((a) => a.code === '2101');
      if (invAcc && apAcc) {
        const je: JournalEntry = {
          id: makeId('je'),
          entryNo: `JE-${po.poNumber}`,
          date: now.slice(0, 10),
          description: `Penerimaan Pembelian ${po.poNumber} - ${po.supplierName}`,
          source: 'purchase',
          referenceId: po.id,
          totalDebit: po.totalAmount,
          totalCredit: po.totalAmount,
          lines: [
            { accountId: invAcc.id, accountCode: invAcc.code, accountName: invAcc.name, debit: po.totalAmount, credit: 0 },
            { accountId: apAcc.id, accountCode: apAcc.code, accountName: apAcc.name, debit: 0, credit: po.totalAmount },
          ],
          createdByUid: member.uid,
          createdByName: member.displayName,
          createdAt: now,
        };
        await upsertTenantDoc(tenant.id, 'journalEntries', je);
        await updateTenantDoc(tenant.id, 'accounts', invAcc.id, { balance: invAcc.balance + po.totalAmount, updatedAt: now });
        await updateTenantDoc(tenant.id, 'accounts', apAcc.id, { balance: apAcc.balance + po.totalAmount, updatedAt: now });
      }

      setFeedback(`${po.poNumber} diterima — stok & utang supplier telah diperbarui.`);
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
            Pembelian & Supplier
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">{purchaseOrders.length} PO · {suppliers.length} supplier</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button onClick={() => setTab('po')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'po' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>Purchase Order</button>
            <button onClick={() => setTab('suppliers')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'suppliers' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>Supplier</button>
          </div>
          <button
            onClick={() => (tab === 'po' ? setPoModal(true) : setSupModal(true))}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            {tab === 'po' ? 'Buat PO' : 'Tambah Supplier'}
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300">{feedback}</div>
      )}

      {tab === 'po' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {purchaseOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">Belum ada Purchase Order.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="text-left font-medium px-5 py-3">No. PO</th>
                    <th className="text-left font-medium px-5 py-3">Supplier</th>
                    <th className="text-left font-medium px-5 py-3">Cabang</th>
                    <th className="text-left font-medium px-5 py-3">Status</th>
                    <th className="text-right font-medium px-5 py-3">Total</th>
                    <th className="text-right font-medium px-5 py-3">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {purchaseOrders.map((po) => (
                    <tr key={po.id}>
                      <td className="px-5 py-3 font-mono text-xs">{po.poNumber}</td>
                      <td className="px-5 py-3">{po.supplierName}</td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{po.branchName}</td>
                      <td className="px-5 py-3 text-xs capitalize">{po.status}</td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(po.totalAmount, tenant.currency)}</td>
                      <td className="px-5 py-3 text-right">
                        {po.status === 'ordered' && (
                          <button onClick={() => handleReceivePO(po)} disabled={busy} className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">
                            Terima Barang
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
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {suppliers.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">Belum ada data supplier.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="text-left font-medium px-5 py-3">Supplier</th>
                    <th className="text-left font-medium px-5 py-3">Kontak</th>
                    <th className="text-left font-medium px-5 py-3">Telepon</th>
                    <th className="text-right font-medium px-5 py-3">Utang Berjalan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="px-5 py-3 font-medium">{s.name}</td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{s.contactName || '—'}</td>
                      <td className="px-5 py-3 text-xs font-mono">{s.phone || '—'}</td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(s.payableBalance, tenant.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {supModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveSupplier} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-3">
            <div className="flex justify-between"><h3 className="text-base font-semibold">Tambah Supplier</h3><button type="button" onClick={() => setSupModal(false)}><X className="w-4 h-4" /></button></div>
            <input required placeholder="Nama Perusahaan Supplier *" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Nama PIC" value={supForm.contactName} onChange={(e) => setSupForm({ ...supForm, contactName: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Telepon / WhatsApp" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Email" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Alamat" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSupModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {poModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreatePO} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-3">
            <div className="flex justify-between"><h3 className="text-base font-semibold">Buat Purchase Order</h3><button type="button" onClick={() => setPoModal(false)}><X className="w-4 h-4" /></button></div>
            <select required value={poForm.supplierId || suppliers[0]?.id || ''} onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select value={poForm.branchId} onChange={(e) => setPoForm({ ...poForm, branchId: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <select required value={poForm.productId || products[0]?.id || ''} onChange={(e) => setPoForm({ ...poForm, productId: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} (HPP {formatCurrency(p.costPrice, tenant.currency)})</option>)}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <input type="number" min={1} required value={poForm.qty} onChange={(e) => setPoForm({ ...poForm, qty: e.target.value })} placeholder="Qty" className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              <input type="number" min={0} value={poForm.unitCost} onChange={(e) => setPoForm({ ...poForm, unitCost: e.target.value })} placeholder="Harga Satuan" className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPoModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy || suppliers.length === 0 || products.length === 0} className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white">Simpan PO</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

interface CrmProps {
  tenant: Tenant;
  member: TenantMember;
  customers: Customer[];
  onRefresh: () => Promise<void>;
}

export function CrmModule({ tenant, member, customers, onRefresh }: CrmProps) {
  const [modal, setModal] = useState(false);
  const [payTarget, setPayTarget] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    segment: 'regular' as Customer['segment'],
    discountPercent: '0',
  });
  const [busy, setBusy] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const cus: Customer = {
        id: makeId('cus'),
        code: `PLG-${Math.floor(100 + Math.random() * 900)}`,
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        segment: form.segment,
        discountPercent: Math.max(0, Number(form.discountPercent) || 0),
        loyaltyPoints: 0,
        receivableBalance: 0,
        totalSpent: 0,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'customers', cus);
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'CUSTOMER_CREATED', 'crm', `Menambah pelanggan ${cus.name}.`, cus.id);
      setForm({ name: '', phone: '', email: '', address: '', segment: 'regular', discountPercent: '0' });
      setModal(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handlePayReceivable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = Math.min(payTarget.receivableBalance, Math.max(0, Number(payAmount) || 0));
    if (amt <= 0) return;
    setBusy(true);
    try {
      await updateTenantDoc(tenant.id, 'customers', payTarget.id, {
        receivableBalance: payTarget.receivableBalance - amt,
        updatedAt: new Date().toISOString(),
      });
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'RECEIVABLE_PAID', 'crm', `Pembayaran piutang ${payTarget.name} sebesar ${amt}.`, payTarget.id);
      setPayTarget(null);
      setPayAmount('');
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
            Pelanggan (CRM)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {customers.length} pelanggan · Total piutang {formatCurrency(customers.reduce((a, c) => a + c.receivableBalance, 0), tenant.currency)}
          </p>
        </div>
        <button onClick={() => setModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium self-start">
          <Plus className="w-4 h-4" />
          Tambah Pelanggan
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {customers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Belum ada data pelanggan.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="text-left font-medium px-5 py-3">Pelanggan</th>
                  <th className="text-left font-medium px-5 py-3">Segmen</th>
                  <th className="text-left font-medium px-5 py-3">Kontak</th>
                  <th className="text-right font-medium px-5 py-3">Poin</th>
                  <th className="text-right font-medium px-5 py-3">Total Belanja</th>
                  <th className="text-right font-medium px-5 py-3">Piutang</th>
                  <th className="text-right font-medium px-5 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{c.name}</td>
                    <td className="px-5 py-3 text-xs capitalize text-slate-600 dark:text-slate-300">{c.segment}</td>
                    <td className="px-5 py-3 text-xs text-slate-500">{c.phone || c.email || '—'}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">{c.loyaltyPoints}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(c.totalSpent, tenant.currency)}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-amber-700 dark:text-amber-400">{formatCurrency(c.receivableBalance, tenant.currency)}</td>
                    <td className="px-5 py-3 text-right">
                      {c.receivableBalance > 0 && (
                        <button onClick={() => { setPayTarget(c); setPayAmount(String(c.receivableBalance)); }} className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
                          Lunasi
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

      {modal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-3">
            <div className="flex justify-between"><h3 className="text-base font-semibold">Tambah Pelanggan</h3><button type="button" onClick={() => setModal(false)}><X className="w-4 h-4" /></button></div>
            <input required placeholder="Nama Pelanggan *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <div className="grid grid-cols-2 gap-3">
              <select value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value as Customer['segment'] })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="regular">Regular</option>
                <option value="member">Member</option>
                <option value="vip">VIP</option>
                <option value="wholesale">Grosir</option>
              </select>
              <input type="number" min={0} max={100} placeholder="Diskon %" value={form.discountPercent} onChange={(e) => setForm({ ...form, discountPercent: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <input placeholder="Telepon / WhatsApp" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {payTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handlePayReceivable} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-sm w-full p-6 space-y-3">
            <h3 className="text-base font-semibold">Pelunasan Piutang</h3>
            <p className="text-xs text-slate-500">{payTarget.name} · Sisa {formatCurrency(payTarget.receivableBalance, tenant.currency)}</p>
            <input type="number" min={1} max={payTarget.receivableBalance} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayTarget(null)} className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy} className="px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white">Catat Bayar</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
