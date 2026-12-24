import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Download,
  ImagePlus,
  LayoutGrid,
  List,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteTenantDoc,
  logAudit,
  updateTenantDoc,
  upsertTenantDoc,
} from '../services/firestoreService';
import {
  downloadCsv,
  formatCurrency,
  formatDateTime,
  makeId,
} from '../lib/permissions';
import { compressProductImage, isSafeImageUrl } from '../lib/imageUpload';
import {
  Branch,
  Category,
  Product,
  StockMovement,
  Tenant,
  TenantMember,
} from '../types/retail';

interface ProductsProps {
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  activeBranchId: string;
  categories: Category[];
  products: Product[];
  canEdit: boolean;
  canDelete?: boolean;
  onRefresh: () => Promise<void>;
}

export function ProductsModule({
  tenant,
  member,
  branches,
  activeBranchId,
  categories,
  products,
  canEdit,
  canDelete = false,
  onRefresh,
}: ProductsProps) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [inlineCatOpen, setInlineCatOpen] = useState(false);
  const [inlineCatName, setInlineCatName] = useState('');
  const [savingInlineCat, setSavingInlineCat] = useState(false);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageError, setImageError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState({
    sku: '',
    barcode: '',
    name: '',
    categoryId: '',
    unit: 'Pcs',
    variant: '',
    costPrice: '0',
    sellPrice: '0',
    minStock: '5',
    initialStock: '0',
    description: '',
    imageUrl: '',
    status: 'active' as 'active' | 'inactive',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      const qty = activeBranchId === 'all' ? p.totalStock : p.branchStock?.[activeBranchId] ?? 0;
      if (lowOnly && qty > p.minStock) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter, lowOnly, activeBranchId]);

  const openCreate = () => {
    setEditing(null);
    setImageError('');
    setInlineCatOpen(false);
    setInlineCatName('');
    setForm({
      sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
      barcode: '',
      name: '',
      categoryId: categories[0]?.id || '',
      unit: 'Pcs',
      variant: '',
      costPrice: '0',
      sellPrice: '0',
      minStock: '5',
      initialStock: '0',
      description: '',
      imageUrl: '',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setImageError('');
    setInlineCatOpen(false);
    setInlineCatName('');
    const targetBranch = activeBranchId === 'all' ? branches[0]?.id || 'br_main' : activeBranchId;
    const branchQty = p.branchStock?.[targetBranch] ?? 0;
    setForm({
      sku: p.sku,
      barcode: p.barcode || '',
      name: p.name,
      categoryId: p.categoryId || '',
      unit: p.unit,
      variant: p.variant || '',
      costPrice: String(p.costPrice),
      sellPrice: String(p.sellPrice),
      minStock: String(p.minStock),
      initialStock: String(branchQty),
      description: p.description || '',
      imageUrl: p.imageUrl || '',
      status: p.status,
    });
    setModalOpen(true);
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    setImageError('');
    try {
      const compressed = await compressProductImage(file);
      setForm((prev) => ({ ...prev, imageUrl: compressed }));
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Gagal memproses gambar produk.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanImage = form.imageUrl.trim();
    if (cleanImage && !isSafeImageUrl(cleanImage)) {
      setImageError('URL gambar harus diawali https:// atau http://, atau unggah file JPG/PNG/WebP.');
      return;
    }
    setBusy(true);
    setError('');
    setImageError('');
    try {
      const now = new Date().toISOString();
      const cat = categories.find((c) => c.id === form.categoryId);
      const targetBranch = activeBranchId === 'all' ? branches[0]?.id || 'br_main' : activeBranchId;
      const targetBranchName = branches.find((b) => b.id === targetBranch)?.name || 'Cabang Pusat';
      const nextBranchQty = Math.max(0, Number(form.initialStock) || 0);
      const prevBranchQty = editing ? editing.branchStock?.[targetBranch] ?? 0 : 0;
      const branchStock = editing
        ? { ...editing.branchStock, [targetBranch]: nextBranchQty }
        : { [targetBranch]: nextBranchQty };
      const totalStock = Object.values(branchStock).reduce((a, b) => a + b, 0);

      const prod: Product = {
        id: editing ? editing.id : makeId('prd'),
        sku: form.sku.trim(),
        ...(form.barcode.trim() ? { barcode: form.barcode.trim() } : {}),
        name: form.name.trim(),
        ...(cat ? { categoryId: cat.id, categoryName: cat.name } : {}),
        unit: form.unit.trim() || 'Pcs',
        ...(form.variant.trim() ? { variant: form.variant.trim() } : {}),
        costPrice: Math.max(0, Number(form.costPrice) || 0),
        sellPrice: Math.max(0, Number(form.sellPrice) || 0),
        minStock: Math.max(0, Number(form.minStock) || 0),
        status: form.status,
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        ...(cleanImage ? { imageUrl: cleanImage } : {}),
        branchStock,
        totalStock,
        createdAt: editing ? editing.createdAt : now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'products', prod);

      if ((!editing && nextBranchQty > 0) || (editing && nextBranchQty !== prevBranchQty)) {
        const mv: StockMovement = {
          id: makeId('mov'),
          productId: prod.id,
          productName: prod.name,
          sku: prod.sku,
          branchId: targetBranch,
          branchName: targetBranchName,
          type: editing ? 'opname' : 'in',
          qtyChange: nextBranchQty - prevBranchQty,
          stockBefore: prevBranchQty,
          stockAfter: nextBranchQty,
          note: editing ? 'Penyesuaian stok dari Edit Produk' : 'Stok awal produk baru',
          createdByUid: member.uid,
          createdByName: member.displayName,
          createdAt: now,
        };
        await upsertTenantDoc(tenant.id, 'stockMovements', mv);
      }

      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        editing ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED',
        'products',
        `${editing ? 'Memperbarui' : 'Menambah'} produk ${prod.name} (${prod.sku}).`,
        prod.id,
      );
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan produk.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCatName.trim();
    if (!clean) return;
    setBusy(true);
    setError('');
    try {
      const now = new Date().toISOString();
      const cat: Category = {
        id: makeId('cat'),
        name: clean,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'categories', cat);
      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        'CATEGORY_CREATED',
        'products',
        `Menambah kategori ${cat.name}.`,
        cat.id,
      );
      setNewCatName('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah kategori.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInlineCategory = async () => {
    const clean = inlineCatName.trim();
    if (!clean) return;
    setSavingInlineCat(true);
    setError('');
    try {
      const existing = categories.find((c) => c.name.trim().toLowerCase() === clean.toLowerCase());
      if (existing) {
        setForm((prev) => ({ ...prev, categoryId: existing.id }));
        setInlineCatName('');
        setInlineCatOpen(false);
        return;
      }
      const now = new Date().toISOString();
      const cat: Category = {
        id: makeId('cat'),
        name: clean,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'categories', cat);
      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        'CATEGORY_CREATED',
        'products',
        `Menambah kategori manual ${cat.name}.`,
        cat.id,
      );
      setForm((prev) => ({ ...prev, categoryId: cat.id }));
      setInlineCatName('');
      setInlineCatOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kategori baru.');
    } finally {
      setSavingInlineCat(false);
    }
  };

  const handleDeleteCategory = async (c: Category) => {
    if (confirmDeleteCatId !== c.id) {
      setConfirmDeleteCatId(c.id);
      return;
    }
    setConfirmDeleteCatId(null);
    setBusy(true);
    setError('');
    try {
      await deleteTenantDoc(tenant.id, 'categories', c.id);
      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        'CATEGORY_DELETED',
        'products',
        `Menghapus kategori ${c.name}.`,
        c.id,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus kategori.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (p: Product) => {
    if (confirmDeleteId !== p.id) {
      setConfirmDeleteId(p.id);
      return;
    }
    setConfirmDeleteId(null);
    try {
      await deleteTenantDoc(tenant.id, 'products', p.id);
      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        'PRODUCT_DELETED',
        'products',
        `Menghapus produk ${p.name} (${p.sku}).`,
        p.id,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus produk.');
    }
  };

  const previewValid = Boolean(form.imageUrl.trim()) && isSafeImageUrl(form.imageUrl.trim());

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Produk &amp; Katalog
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {products.length} produk · {categories.length} kategori terdaftar
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Tampilan Kartu"
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Tampilan Tabel"
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
          <button
            onClick={() =>
              downloadCsv(
                `produk-${tenant.slug}.csv`,
                ['SKU', 'Barcode', 'Nama', 'Kategori', 'Satuan', 'Harga Beli', 'Harga Jual', 'Total Stok'],
                filtered.map((p) => [p.sku, p.barcode || '', p.name, p.categoryName || '', p.unit, p.costPrice, p.sellPrice, p.totalStock]),
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {canEdit && (
            <>
              <button
                onClick={() => setCatModalOpen(true)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium whitespace-nowrap shrink-0 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                + Kategori
              </button>
              <button
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Tambah Produk
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Search & Category Chip Filters */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama produk, SKU, atau barcode..."
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 cursor-pointer whitespace-nowrap">
            <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} className="accent-blue-600" />
            Stok Menipis Saja
          </label>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCatFilter('all')}
            className={`px-4 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              catFilter === 'all'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Semua
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCatFilter(c.id)}
              className={`px-4 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                catFilter === c.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center text-sm text-slate-500">
          Belum ada produk sesuai filter. Klik <strong>Tambah Produk</strong> untuk mulai membangun katalog dengan foto.
        </div>
      ) : viewMode === 'grid' ? (
        <div className="overflow-x-auto pb-1">
          <div className="grid grid-cols-3 xl:grid-cols-4 gap-3 lg:gap-4 min-w-[540px] md:min-w-0">
          {filtered.map((p) => {
            const qty = activeBranchId === 'all' ? p.totalStock : p.branchStock?.[activeBranchId] ?? 0;
            const hasImg = isSafeImageUrl(p.imageUrl);
            return (
              <div
                key={p.id}
                className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col gap-3 hover:border-blue-500/50 transition-colors"
              >
                <div className="relative aspect-[4/3] rounded-xl bg-slate-50 dark:bg-slate-800/70 overflow-hidden flex items-center justify-center">
                  {hasImg ? (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-slate-400">
                      <Package className="w-8 h-8" />
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          + Tambah Foto
                        </button>
                      )}
                    </div>
                  )}
                  <span className={`absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                    qty <= p.minStock
                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                      : 'bg-white/95 dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-slate-700'
                  }`}>
                    Stok {qty}
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-1">
                      {p.name}
                    </h3>
                    <span className="text-sm font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 shrink-0">
                      {formatCurrency(p.sellPrice, tenant.currency)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 min-h-[2rem]">
                    {p.description || `${p.sku} · ${p.categoryName || 'Umum'} · ${p.unit}${p.variant ? ` (${p.variant})` : ''}`}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] font-mono text-slate-400 truncate">
                    {p.sku}
                  </span>
                  {canEdit && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition-colors"
                      >
                        {hasImg ? 'Edit' : 'Atur Foto'}
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          title={confirmDeleteId === p.id ? 'Klik sekali lagi untuk menghapus' : 'Hapus produk'}
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                            confirmDeleteId === p.id
                              ? 'bg-rose-600 text-white'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                          }`}
                        >
                          {confirmDeleteId === p.id ? 'Hapus?' : <Trash2 className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="text-left font-medium px-5 py-3">Produk</th>
                  <th className="text-left font-medium px-5 py-3">SKU</th>
                  <th className="text-left font-medium px-5 py-3">Kategori</th>
                  <th className="text-right font-medium px-5 py-3">Harga Beli</th>
                  <th className="text-right font-medium px-5 py-3">Harga Jual</th>
                  <th className="text-right font-medium px-5 py-3">Stok</th>
                  <th className="text-right font-medium px-5 py-3">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((p) => {
                  const qty = activeBranchId === 'all' ? p.totalStock : p.branchStock?.[activeBranchId] ?? 0;
                  const hasImg = isSafeImageUrl(p.imageUrl);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                            {hasImg ? (
                              <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-white truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-500 truncate">{p.unit}{p.variant ? ` · ${p.variant}` : ''}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{p.sku}</td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">{p.categoryName || '—'}</td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        {formatCurrency(p.costPrice, tenant.currency)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                        {formatCurrency(p.sellPrice, tenant.currency)}
                      </td>
                      <td className={`px-5 py-3 text-right font-mono text-xs tabular-nums ${qty <= p.minStock ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-slate-700 dark:text-slate-300'}`}>
                        {qty}
                      </td>
                      <td className="px-5 py-3 text-right space-x-2 whitespace-nowrap">
                        {canEdit && (
                          <>
                            <button onClick={() => openEdit(p)} className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">
                              {hasImg ? 'Edit' : 'Edit / Foto'}
                            </button>
                            {canDelete && (
                              <button
                                onClick={() => handleDelete(p)}
                                className={`text-xs hover:underline inline-flex items-center ${
                                  confirmDeleteId === p.id ? 'text-rose-700 font-semibold' : 'text-rose-600'
                                }`}
                              >
                                {confirmDeleteId === p.id ? 'Yakin hapus?' : <Trash2 className="w-3.5 h-3.5" />}
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  {editing ? 'Edit Produk & Foto' : 'Tambah Produk Baru'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Lengkapi detail dan foto agar produk tampil menarik di kasir POS.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup form"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Product Image Upload Section */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5">
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Foto Produk
              </label>
              <div className="flex flex-col sm:flex-row gap-3.5 items-start">
                <div className="w-24 h-24 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                  {previewValid ? (
                    <img
                      src={form.imageUrl.trim()}
                      alt="Pratinjau produk"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center text-slate-400 px-1">
                      <ImagePlus className="w-6 h-6 mx-auto mb-1" />
                      <span className="text-[10px] leading-tight block">Belum ada foto</span>
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 w-full space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleImageFileChange}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-60 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingImage ? 'Memproses...' : form.imageUrl ? 'Ganti Foto' : 'Unggah Foto'}
                    </button>
                    {form.imageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm({ ...form, imageUrl: '' });
                          setImageError('');
                        }}
                        className="px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        Hapus Foto
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={form.imageUrl.startsWith('data:image/') ? '' : form.imageUrl}
                    onChange={(e) => {
                      setForm({ ...form, imageUrl: e.target.value });
                      setImageError('');
                    }}
                    placeholder={
                      form.imageUrl.startsWith('data:image/')
                        ? 'Foto tersimpan dari unggahan perangkat (klik Ganti Foto untuk mengubah)'
                        : 'Atau tempel URL gambar https://...'
                    }
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
                  />
                  <p className="text-[11px] text-slate-500">
                    JPG, PNG, atau WebP — otomatis dikompresi agar ringan saat ditampilkan di kasir.
                  </p>
                  {imageError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{imageError}</p>
                  )}
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">SKU *</label>
                <input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Barcode</label>
                <input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nama Produk *</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Deskripsi Singkat</label>
              <input
                value={form.description}
                maxLength={500}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Contoh: Komposisi, rasa, atau keunggulan singkat produk..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium">Kategori</label>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineCatOpen((v) => !v);
                      setInlineCatName('');
                    }}
                    className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {inlineCatOpen ? 'Tutup' : '+ Tambah Baru'}
                  </button>
                </div>
                <select
                  value={form.categoryId}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__NEW__') {
                      setInlineCatOpen(true);
                      return;
                    }
                    setForm({ ...form, categoryId: val });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
                >
                  <option value="">Tanpa kategori</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  <option value="__NEW__">+ Tambah kategori manual...</option>
                </select>
                {inlineCatOpen && (
                  <div className="mt-2 p-2 rounded-lg bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-1.5">
                    <input
                      type="text"
                      value={inlineCatName}
                      onChange={(e) => setInlineCatName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveInlineCategory();
                        }
                      }}
                      placeholder="Ketik nama kategori baru..."
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setInlineCatOpen(false);
                          setInlineCatName('');
                        }}
                        className="px-2 py-1 text-[11px] rounded-md text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={savingInlineCat || !inlineCatName.trim()}
                        onClick={handleSaveInlineCategory}
                        className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
                      >
                        {savingInlineCat ? 'Menyimpan...' : 'Simpan'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Satuan *</label>
                <input required value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Varian</label>
                <input value={form.variant} onChange={(e) => setForm({ ...form, variant: e.target.value })} placeholder="Mis. Porsi Kecil" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Harga Beli</label>
                <input type="number" min={0} value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Harga Jual</label>
                <input type="number" min={0} value={form.sellPrice} onChange={(e) => setForm({ ...form, sellPrice: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Minimum Stok</label>
                <input type="number" min={0} value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {editing ? 'Stok Cabang Aktif (ubah untuk penyesuaian langsung)' : 'Stok Awal Cabang Aktif'}
              </label>
              <input
                type="number"
                min={0}
                value={form.initialStock}
                onChange={(e) => setForm({ ...form, initialStock: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy || uploadingImage} className="px-5 py-2 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-60 transition-colors">
                {busy ? 'Menyimpan...' : 'Simpan Produk'}
              </button>
            </div>
          </form>
        </div>
      )}

      {catModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Kelola &amp; Tambah Kategori</h3>
              <button
                type="button"
                onClick={() => {
                  setCatModalOpen(false);
                  setConfirmDeleteCatId(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="flex gap-2">
              <input
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Ketik nama kategori baru..."
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white shrink-0 disabled:opacity-60"
              >
                Tambah
              </button>
            </form>
            <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
              <p className="text-[11px] font-medium text-slate-500 mb-2">
                Kategori Terdaftar ({categories.length})
              </p>
              {categories.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">Belum ada kategori. Tambahkan kategori pertama di atas.</p>
              ) : (
                <ul className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {categories.map((c) => (
                    <li key={c.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{c.name}</span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(c)}
                          className={`px-2 py-1 rounded text-[11px] font-medium shrink-0 ${
                            confirmDeleteCatId === c.id
                              ? 'bg-rose-600 text-white'
                              : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                          }`}
                        >
                          {confirmDeleteCatId === c.id ? 'Hapus?' : <Trash2 className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setCatModalOpen(false);
                  setConfirmDeleteCatId(null);
                }}
                className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface InventoryProps {
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  activeBranchId: string;
  products: Product[];
  stockMovements: StockMovement[];
  onRefresh: () => Promise<void>;
}

export function InventoryModule({
  tenant,
  member,
  branches,
  activeBranchId,
  products,
  stockMovements,
  onRefresh,
}: InventoryProps) {
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [sourceBranchId, setSourceBranchId] = useState(
    activeBranchId === 'all' ? branches[0]?.id || 'br_main' : activeBranchId,
  );
  const [targetBranchId, setTargetBranchId] = useState(branches[1]?.id || branches[0]?.id || 'br_main');
  const [moveType, setMoveType] = useState<'in' | 'out' | 'transfer' | 'opname'>('in');
  const [qtyInput, setQtyInput] = useState('10');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const prod = products.find((p) => p.id === (productId || products[0]?.id));
    if (!prod) {
      setError('Pilih produk terlebih dahulu.');
      return;
    }
    const val = Math.max(0, Number(qtyInput) || 0);
    const srcBranch = branches.find((b) => b.id === sourceBranchId);
    const before = prod.branchStock?.[sourceBranchId] ?? 0;
    const now = new Date().toISOString();

    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const nextStockMap = { ...prod.branchStock };
      let after = before;
      let qtyChange = val;

      if (moveType === 'in') {
        after = before + val;
        nextStockMap[sourceBranchId] = after;
      } else if (moveType === 'out') {
        if (val > before) {
          throw new Error(`Stok tidak cukup. Tersedia ${before} ${prod.unit}.`);
        }
        after = before - val;
        qtyChange = -val;
        nextStockMap[sourceBranchId] = after;
      } else if (moveType === 'opname') {
        after = val;
        qtyChange = val - before;
        nextStockMap[sourceBranchId] = after;
      } else if (moveType === 'transfer') {
        if (sourceBranchId === targetBranchId) {
          throw new Error('Cabang tujuan harus berbeda dari cabang asal.');
        }
        if (val > before) {
          throw new Error(`Stok cabang asal tidak mencukupi (${before} ${prod.unit}).`);
        }
        after = before - val;
        qtyChange = -val;
        nextStockMap[sourceBranchId] = after;
        nextStockMap[targetBranchId] = (nextStockMap[targetBranchId] ?? 0) + val;
      }

      const nextTotal = Object.values(nextStockMap).reduce((a, b) => a + b, 0);
      await updateTenantDoc(tenant.id, 'products', prod.id, {
        branchStock: nextStockMap,
        totalStock: nextTotal,
        updatedAt: now,
      });

      const mv: StockMovement = {
        id: makeId('mov'),
        productId: prod.id,
        productName: prod.name,
        sku: prod.sku,
        branchId: sourceBranchId,
        branchName: srcBranch?.name || '',
        ...(moveType === 'transfer' ? { targetBranchId } : {}),
        type: moveType,
        qtyChange,
        stockBefore: before,
        stockAfter: after,
        note: note.trim() || `Pergerakan ${moveType}`,
        createdByUid: member.uid,
        createdByName: member.displayName,
        createdAt: now,
      };
      await upsertTenantDoc(tenant.id, 'stockMovements', mv);
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'STOCK_UPDATED', 'inventory', `${moveType.toUpperCase()} ${prod.name}: ${before} → ${after} (${srcBranch?.name}).`, prod.id);
      setNote('');
      setFeedback('Pergerakan stok berhasil disimpan ke kartu stok.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui stok.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Inventaris & Kartu Stok
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Stok masuk, keluar, transfer lintas cabang, dan stock opname
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAdjust} className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Catat Pergerakan Stok</h2>
          </div>

          {error && <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">{error}</div>}
          {feedback && <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-xs text-blue-700 dark:text-blue-300">{feedback}</div>}

          <div>
            <label className="block text-xs font-medium mb-1">Jenis Transaksi</label>
            <select value={moveType} onChange={(e) => setMoveType(e.target.value as typeof moveType)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              <option value="in">Stok Masuk</option>
              <option value="out">Stok Keluar</option>
              <option value="transfer">Transfer Antar Cabang</option>
              <option value="opname">Stock Opname (Set Fisik)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Produk</label>
            <select value={productId || products[0]?.id || ''} onChange={(e) => setProductId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} (Stok: {p.branchStock?.[sourceBranchId] ?? 0})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Cabang Asal</label>
            <select value={sourceBranchId} onChange={(e) => setSourceBranchId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          {moveType === 'transfer' && (
            <div>
              <label className="block text-xs font-medium mb-1">Cabang Tujuan</label>
              <select value={targetBranchId} onChange={(e) => setTargetBranchId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">
              {moveType === 'opname' ? 'Jumlah Stok Fisik Aktual' : 'Jumlah Unit'}
            </label>
            <input type="number" min={0} required value={qtyInput} onChange={(e) => setQtyInput(e.target.value)} className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Catatan</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Contoh: Pengiriman PO / Audit bulanan" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <button type="submit" disabled={busy || products.length === 0} className="w-full py-2.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-sm font-medium disabled:opacity-50">
            {busy ? 'Menyimpan...' : 'Konfirmasi Pergerakan'}
          </button>
        </form>

        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Riwayat Kartu Stok</h2>
          </div>
          {stockMovements.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">Belum ada riwayat pergerakan barang.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                    <th className="text-left font-medium px-5 py-3">Waktu</th>
                    <th className="text-left font-medium px-5 py-3">Produk</th>
                    <th className="text-left font-medium px-5 py-3">Cabang</th>
                    <th className="text-left font-medium px-5 py-3">Jenis</th>
                    <th className="text-right font-medium px-5 py-3">Perubahan</th>
                    <th className="text-right font-medium px-5 py-3">Akhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {stockMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3 text-slate-500 tabular-nums">{formatDateTime(m.createdAt)}</td>
                      <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{m.productName}</td>
                      <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{m.branchName}</td>
                      <td className="px-5 py-3 capitalize text-slate-600 dark:text-slate-300">{m.type}</td>
                      <td className={`px-5 py-3 text-right font-mono tabular-nums font-medium ${m.qtyChange >= 0 ? 'text-blue-700 dark:text-blue-400' : 'text-rose-600'}`}>
                        {m.qtyChange >= 0 ? `+${m.qtyChange}` : m.qtyChange}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">{m.stockAfter}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
