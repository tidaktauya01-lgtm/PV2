import React, { useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { Check, Clock, Copy, Eye, EyeOff, KeyRound, Plus, Shield, Trash2, X } from 'lucide-react';
import { provisioningAuth } from '../lib/firebase';
import { deleteMemberInvite, deleteTenantDoc, inviteOrAddMember, logAudit, upsertTenantDoc } from '../services/firestoreService';
import { ALL_ACTIONS, ALL_MODULES, formatCurrency, formatDateTime, makeId, slugify } from '../lib/permissions';
import {
  Attendance,
  Branch,
  PermissionAction,
  RoleDefinition,
  Sale,
  Tenant,
  TenantMember,
} from '../types/retail';

interface HrmProps {
  tenant: Tenant;
  member: TenantMember;
  members: TenantMember[];
  roles: RoleDefinition[];
  branches: Branch[];
  attendance: Attendance[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
}

export function HrmModule({
  tenant,
  member,
  members,
  roles,
  branches,
  attendance,
  canManage,
  onRefresh,
}: HrmProps) {
  const [tab, setTab] = useState<'employees' | 'attendance' | 'roles'>('employees');
  const [roleModal, setRoleModal] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [empModal, setEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<TenantMember | null>(null);
  const [empForm, setEmpForm] = useState({
    uid: '',
    displayName: '',
    email: '',
    password: '',
    roleId: 'cashier',
    division: 'Operasional',
    jobTitle: 'Kasir',
    branchScope: 'selected' as 'all' | 'selected',
    branchIds: [] as string[],
    salary: '0',
    status: 'active' as 'active' | 'inactive',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showAdvancedUid, setShowAdvancedUid] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{
    name: string;
    role: string;
    email: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [copiedSlug, setCopiedSlug] = useState(false);
  const [pendingDeleteUid, setPendingDeleteUid] = useState<string | null>(null);

  const visibleMembers = useMemo(() => {
    const linkedEmails = new Set(
      members.filter((m) => !m.uid.startsWith('emp_')).map((m) => m.email.trim().toLowerCase()),
    );
    return members.filter(
      (m) => !(m.uid.startsWith('emp_') && linkedEmails.has(m.email.trim().toLowerCase())),
    );
  }, [members]);

  const handleCopySlug = async () => {
    try {
      await navigator.clipboard.writeText(tenant.slug);
      setCopiedSlug(true);
      setTimeout(() => setCopiedSlug(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let pwd = '';
    for (let i = 0; i < 8; i++) {
      pwd += chars[Math.floor(Math.random() * chars.length)];
    }
    setEmpForm((prev) => ({ ...prev, password: pwd }));
    setShowPassword(true);
  };

  const handleCopyCreds = async () => {
    if (!createdCreds) return;
    const text = `Akun ${createdCreds.role} - ${tenant.name}\nNama: ${createdCreds.name}\nEmail: ${createdCreds.email}\nKata Sandi: ${createdCreds.password}\n\nSilakan masuk di tab "Owner / Kasir / Staf".`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const openAddEmployee = () => {
    setEditingEmp(null);
    setError('');
    setShowPassword(false);
    setShowAdvancedUid(false);
    setEmpForm({
      uid: '',
      displayName: '',
      email: '',
      password: '',
      roleId: roles.find((r) => r.id === 'cashier')?.id || roles[0]?.id || 'cashier',
      division: 'Operasional',
      jobTitle: '',
      branchScope: branches.length <= 1 ? 'all' : 'selected',
      branchIds: branches[0] ? [branches[0].id] : [],
      salary: '0',
      status: 'active',
    });
    setEmpModal(true);
  };

  const openEditEmployee = (emp: TenantMember) => {
    setEditingEmp(emp);
    setError('');
    setShowPassword(false);
    setShowAdvancedUid(false);
    setEmpForm({
      uid: emp.uid,
      displayName: emp.displayName,
      email: emp.email,
      password: '',
      roleId: emp.roleId,
      division: emp.division || '',
      jobTitle: emp.jobTitle || '',
      branchScope: emp.branchScope,
      branchIds: emp.branchIds || [],
      salary: String(emp.salary || 0),
      status: emp.status,
    });
    setEmpModal(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = empForm.email.trim().toLowerCase();
    const trimmedName = empForm.displayName.trim();
    const trimmedPwd = empForm.password.trim();

    if (!trimmedName || !trimmedEmail) {
      setError('Nama lengkap dan email wajib diisi.');
      return;
    }
    if (!editingEmp && trimmedPwd && trimmedPwd.length < 6) {
      setError('Kata sandi awal minimal 6 karakter.');
      return;
    }

    const roleObj = roles.find((r) => r.id === empForm.roleId);
    setBusy(true);
    setError('');
    setFeedback('');
    setCreatedCreds(null);

    let resolvedUid = (editingEmp ? editingEmp.uid : empForm.uid.trim() || '').replace(
      /[^a-zA-Z0-9_-]/g,
      '',
    );
    let provisionedNow = false;

    try {
      // Create a real Firebase Auth account using secondary auth instance so Owner stays signed in.
      if (!editingEmp && trimmedPwd) {
        try {
          const cred = await createUserWithEmailAndPassword(
            provisioningAuth,
            trimmedEmail,
            trimmedPwd,
          );
          resolvedUid = cred.user.uid;
          provisionedNow = true;
          try {
            await updateProfile(cred.user, { displayName: trimmedName });
          } catch {
            // non-critical
          }
          try {
            await sendEmailVerification(cred.user);
          } catch {
            // non-critical
          }
        } catch (authErr) {
          const code = (authErr as { code?: string })?.code || '';
          if (code === 'auth/operation-not-allowed') {
            setError(
              'Login Email/Password belum diaktifkan di Firebase Console. Buka Firebase Console → Authentication → Sign-in method → Email/Password → Aktifkan & Simpan, lalu coba lagi.',
            );
          } else if (code === 'auth/email-already-in-use') {
            setError(
              'Email ini sudah memiliki akun. Kosongkan kolom kata sandi jika karyawan sudah punya akun login sendiri, atau gunakan email lain.',
            );
          } else if (code === 'auth/invalid-email') {
            setError('Format email tidak valid.');
          } else if (code === 'auth/weak-password') {
            setError('Kata sandi terlalu lemah (minimal 6 karakter).');
          } else {
            setError(authErr instanceof Error ? authErr.message : 'Gagal membuat akun login karyawan.');
          }
          setBusy(false);
          return;
        } finally {
          // Always sign out secondary app so Owner session stays completely isolated.
          await signOut(provisioningAuth).catch(() => {});
        }
      }

      if (!resolvedUid) {
        resolvedUid = makeId('emp');
      }

      const now = new Date().toISOString();
      const record: TenantMember = {
        uid: resolvedUid,
        email: trimmedEmail,
        displayName: trimmedName,
        roleId: roleObj?.id || empForm.roleId,
        roleName: roleObj?.name || empForm.roleId,
        ...(empForm.division.trim() ? { division: empForm.division.trim() } : {}),
        ...(empForm.jobTitle.trim() ? { jobTitle: empForm.jobTitle.trim() } : {}),
        branchScope: empForm.branchScope,
        branchIds: empForm.branchScope === 'all' ? [] : empForm.branchIds.slice(0, 25),
        status: empForm.status,
        salary: Math.max(0, Number(empForm.salary) || 0),
        createdAt: editingEmp ? editingEmp.createdAt : now,
        updatedAt: now,
      };
      await inviteOrAddMember(
        tenant.id,
        record,
        {
          uid: member.uid,
          name: member.displayName,
          role: member.roleName,
        },
        tenant.name,
      );
      setEmpModal(false);
      if (provisionedNow) {
        setCreatedCreds({
          name: record.displayName,
          role: record.roleName,
          email: record.email,
          password: trimmedPwd,
        });
        setFeedback(`Akun login ${record.displayName} berhasil dibuat dan langsung terhubung sebagai ${record.roleName}.`);
      } else {
        setFeedback(
          editingEmp
            ? `Data karyawan ${record.displayName} berhasil diperbarui.`
            : `Karyawan ${record.displayName} berhasil ditambahkan dengan peran ${record.roleName}.`,
        );
      }
      await onRefresh();
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Gagal menyimpan data karyawan.';
      let friendly = raw;
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.error) friendly = `Akses ditolak atau data tidak valid: ${parsed.error}`;
      } catch {
        // plain error
      }
      setError(friendly);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEmployee = async (emp: TenantMember) => {
    if (emp.uid === member.uid) return;
    if (pendingDeleteUid !== emp.uid) {
      setPendingDeleteUid(emp.uid);
      return;
    }
    setPendingDeleteUid(null);
    setBusy(true);
    setError('');
    try {
      await deleteTenantDoc(tenant.id, 'members', emp.uid);
      if (emp.email) {
        await deleteMemberInvite(tenant.id, emp.email);
      }
      await logAudit(
        tenant.id,
        { uid: member.uid, name: member.displayName, role: member.roleName },
        'MEMBER_DELETED',
        'hrm',
        `Menghapus karyawan ${emp.displayName} (${emp.email}).`,
        emp.uid,
      );
      setFeedback(`Karyawan ${emp.displayName} telah dihapus.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus karyawan.');
    } finally {
      setBusy(false);
    }
  };

  const toggleEmpBranch = (branchId: string) => {
    setEmpForm((prev) => {
      const exists = prev.branchIds.includes(branchId);
      return {
        ...prev,
        branchIds: exists
          ? prev.branchIds.filter((id) => id !== branchId)
          : [...prev.branchIds, branchId],
      };
    });
  };

  const handleClockIn = async () => {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const br = branches.find((b) => b.id === (member.branchIds[0] || branches[0]?.id));
      const att: Attendance = {
        id: makeId('att'),
        memberUid: member.uid,
        memberName: member.displayName,
        branchId: br?.id || 'br_main',
        branchName: br?.name || 'Cabang Pusat',
        date: now.slice(0, 10),
        clockIn: now,
        shiftName: 'Reguler',
        status: 'present',
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'attendance', att);
      setFeedback('Absensi masuk berhasil dicatat.');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = slugify(newRoleName).replace(/-/g, '_');
    if (!id) return;
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const r: RoleDefinition = {
        id,
        name: newRoleName.trim(),
        description: newRoleDesc.trim(),
        isSystem: false,
        permissions: { dashboard: ['view'] },
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'roles', r);
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'ROLE_CREATED', 'hrm', `Membuat custom role ${r.name}.`, r.id);
      setNewRoleName('');
      setNewRoleDesc('');
      setRoleModal(false);
      setFeedback(`Role "${r.name}" berhasil ditambahkan.`);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const togglePermission = async (role: RoleDefinition, moduleKey: string, action: PermissionAction) => {
    if (!canManage || role.id === 'owner') return;
    const current = role.permissions?.[moduleKey] || [];
    const next = current.includes(action)
      ? current.filter((a) => a !== action)
      : [...current, action];
    const updated: RoleDefinition = {
      ...role,
      permissions: { ...role.permissions, [moduleKey]: next },
      updatedAt: new Date().toISOString(),
    };
    await upsertTenantDoc(tenant.id, 'roles', updated);
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            SDM & Hak Akses (RBAC)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {visibleMembers.length} karyawan · {roles.length} peran aktif · Pembatasan cabang terintegrasi
          </p>
        </div>
        <div className="inline-flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          {[
            { id: 'employees', label: 'Karyawan' },
            { id: 'attendance', label: 'Absensi' },
            { id: 'roles', label: 'Role & Permission' },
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
      </div>

      {feedback && (
        <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-700 dark:text-blue-300">{feedback}</div>
      )}

      {createdCreds && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 text-xs">
            <p className="font-semibold text-slate-900 dark:text-white">
              Akun Siap Pakai — {createdCreds.name} ({createdCreds.role})
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              Email: <span className="font-mono font-medium">{createdCreds.email}</span> · Kata Sandi: <span className="font-mono font-semibold text-slate-900 dark:text-white">{createdCreds.password}</span>
            </p>
            <p className="text-[11px] text-slate-500">
              Kata sandi hanya ditampilkan sekali ini dan tidak disimpan di database. Salin lalu kirim ke karyawan agar langsung bisa login.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCreds}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium"
            >
              {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCreds ? 'Tersalin' : 'Salin Info Login'}
            </button>
            <button
              type="button"
              onClick={() => setCreatedCreds(null)}
              className="p-2 text-slate-400 hover:text-slate-600"
              aria-label="Tutup info login"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">{error}</div>
      )}

      {tab === 'employees' && (
        <div className="space-y-4">
          {canManage && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                <p className="font-medium text-slate-900 dark:text-white">
                  Login Otomatis Kasir &amp; Staf · Kode Cadangan: <span className="font-mono text-blue-600 dark:text-blue-400">{tenant.slug}</span>
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Cukup daftarkan email karyawan di sini—saat login memakai email tersebut, kasir langsung masuk otomatis ke <strong>Point of Sale</strong> tanpa mengisi data perusahaan.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopySlug}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copiedSlug ? <Check className="w-3.5 h-3.5 text-blue-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSlug ? 'Tersalin' : 'Salin Kode'}
                </button>
                <button
                  onClick={openAddEmployee}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#0B1120] to-blue-700 text-white text-xs font-medium hover:from-slate-900 hover:to-blue-600 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Karyawan
                </button>
              </div>
            </div>
          )}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="text-left font-medium px-5 py-3">Karyawan</th>
                    <th className="text-left font-medium px-5 py-3">Peran</th>
                    <th className="text-left font-medium px-5 py-3">Divisi / Jabatan</th>
                    <th className="text-left font-medium px-5 py-3">Cakupan Cabang</th>
                    <th className="text-right font-medium px-5 py-3">Gaji</th>
                    <th className="text-right font-medium px-5 py-3">Status</th>
                    {canManage && <th className="text-right font-medium px-5 py-3">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleMembers.map((m) => {
                    const isPendingLogin = m.uid.startsWith('emp_');
                    return (
                    <tr key={m.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900 dark:text-white">{m.displayName}</p>
                        <p className="text-xs text-slate-500">{m.email}</p>
                      </td>
                      <td className="px-5 py-3 text-xs font-medium">{m.roleName}</td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {m.division || '—'} · {m.jobTitle || '—'}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300">
                        {m.branchScope === 'all' ? 'Semua Cabang' : `${m.branchIds.length} cabang`}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {m.salary ? formatCurrency(m.salary, tenant.currency) : '—'}
                      </td>
                      <td className="px-5 py-3 text-right text-xs">
                        <span className={m.status !== 'active' ? 'text-slate-400' : isPendingLogin ? 'text-amber-600 dark:text-amber-400' : 'text-blue-700 dark:text-blue-400'}>
                          {m.status !== 'active' ? 'Nonaktif' : isPendingLogin ? 'Menunggu Login' : 'Terhubung'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-5 py-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            onClick={() => openEditEmployee(m)}
                            className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            Edit
                          </button>
                          {m.uid !== member.uid && (
                            <button
                              onClick={() => handleDeleteEmployee(m)}
                              disabled={busy}
                              className="text-xs text-rose-600 hover:underline inline-flex items-center gap-1"
                              aria-label="Hapus karyawan"
                            >
                              {pendingDeleteUid === m.uid ? (
                                <span>Konfirmasi?</span>
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'attendance' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={handleClockIn} disabled={busy} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium">
              <Clock className="w-4 h-4" />
              Catat Absensi Masuk Hari Ini
            </button>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {attendance.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">Belum ada catatan absensi.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="text-left font-medium px-5 py-3">Karyawan</th>
                      <th className="text-left font-medium px-5 py-3">Cabang</th>
                      <th className="text-left font-medium px-5 py-3">Shift</th>
                      <th className="text-left font-medium px-5 py-3">Waktu Masuk</th>
                      <th className="text-left font-medium px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {attendance.map((a) => (
                      <tr key={a.id}>
                        <td className="px-5 py-3 font-medium">{a.memberName}</td>
                        <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{a.branchName}</td>
                        <td className="px-5 py-3">{a.shiftName || 'Reguler'}</td>
                        <td className="px-5 py-3 tabular-nums font-mono">{formatDateTime(a.clockIn)}</td>
                        <td className="px-5 py-3 capitalize text-blue-700 dark:text-blue-400">{a.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="space-y-4">
          {canManage && (
            <div className="flex justify-end">
              <button onClick={() => setRoleModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium">
                <Plus className="w-4 h-4" />
                Buat Custom Role
              </button>
            </div>
          )}
          <div className="grid gap-4">
            {roles.map((r) => (
              <div key={r.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{r.name}</h3>
                    <span className="text-[11px] text-slate-500">· {r.isSystem ? 'Sistem' : 'Kustom'}</span>
                  </div>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{r.description || 'Role khusus perusahaan'}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                        <th className="text-left py-2 pr-3 font-medium">Modul</th>
                        {ALL_ACTIONS.map((ac) => (
                          <th key={ac} className="text-center py-2 px-1.5 font-medium capitalize">{ac}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                      {ALL_MODULES.filter((m) => m.key !== 'platform').map((m) => (
                        <tr key={m.key}>
                          <td className="py-1.5 pr-3 font-medium text-slate-700 dark:text-slate-300">{m.label}</td>
                          {ALL_ACTIONS.map((ac) => {
                            const checked = (r.permissions?.[m.key] || []).includes(ac);
                            return (
                              <td key={ac} className="text-center py-1.5 px-1.5">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!canManage || r.id === 'owner'}
                                  onChange={() => togglePermission(r, m.key, ac)}
                                  className="rounded border-slate-300"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {empModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEmployee} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {editingEmp ? 'Edit Data Karyawan' : 'Tambah Karyawan Baru'}
              </h3>
              <button type="button" onClick={() => setEmpModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            {error && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">{error}</div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nama Lengkap *</label>
                <input
                  required
                  value={empForm.displayName}
                  onChange={(e) => setEmpForm({ ...empForm, displayName: e.target.value })}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={empForm.email}
                  onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                  placeholder="budi@perusahaan.com"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Peran (Role) *</label>
                <select
                  value={empForm.roleId}
                  onChange={(e) => setEmpForm({ ...empForm, roleId: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Status</label>
                <select
                  value={empForm.status}
                  onChange={(e) => setEmpForm({ ...empForm, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="active">Aktif</option>
                  <option value="inactive">Nonaktif</option>
                </select>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Divisi</label>
                <input
                  value={empForm.division}
                  onChange={(e) => setEmpForm({ ...empForm, division: e.target.value })}
                  placeholder="Operasional / Gudang / Keuangan"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Jabatan</label>
                <input
                  value={empForm.jobTitle}
                  onChange={(e) => setEmpForm({ ...empForm, jobTitle: e.target.value })}
                  placeholder="Contoh: Kasir Senior"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Gaji Bulanan ({tenant.currency})</label>
                <input
                  type="number"
                  min={0}
                  value={empForm.salary}
                  onChange={(e) => setEmpForm({ ...empForm, salary: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Cakupan Cabang</label>
                <select
                  value={empForm.branchScope}
                  onChange={(e) => setEmpForm({ ...empForm, branchScope: e.target.value as 'all' | 'selected' })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="all">Semua Cabang</option>
                  <option value="selected">Cabang Terpilih</option>
                </select>
              </div>
            </div>
            {empForm.branchScope === 'selected' && branches.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Pilih Cabang yang Diizinkan</p>
                <div className="flex flex-wrap gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                  {branches.map((b) => (
                    <label key={b.id} className="inline-flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={empForm.branchIds.includes(b.id)}
                        onChange={() => toggleEmpBranch(b.id)}
                        className="rounded border-slate-300"
                      />
                      <span>{b.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {!editingEmp && (
              <div className="p-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/25 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Kata Sandi Awal Akun Karyawan
                  </label>
                  <button
                    type="button"
                    onClick={generatePassword}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Buat Acak
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    minLength={6}
                    value={empForm.password}
                    onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })}
                    placeholder="Minimal 6 karakter (buat akun login langsung)"
                    className="w-full pl-3 pr-10 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Jika diisi, sistem langsung membuatkan akun login untuk karyawan sehingga mereka tinggal masuk memakai <strong>email &amp; kata sandi</strong> ini. Kosongkan hanya jika karyawan akan masuk memakai akun Google pribadinya.
                </p>
              </div>
            )}
            {!editingEmp && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedUid((v) => !v)}
                  className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 underline"
                >
                  {showAdvancedUid ? 'Sembunyikan UID akun manual' : 'Opsi lanjutan: hubungkan UID Firebase manual'}
                </button>
                {showAdvancedUid && (
                  <input
                    value={empForm.uid}
                    onChange={(e) => setEmpForm({ ...empForm, uid: e.target.value })}
                    placeholder="Tempel UID akun Firebase yang sudah ada"
                    className="mt-2 w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEmpModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50">
                {busy ? 'Menyimpan...' : editingEmp ? 'Simpan Perubahan' : 'Tambah Karyawan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {roleModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateRole} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-3">
            <div className="flex justify-between"><h3 className="text-base font-semibold">Buat Custom Role</h3><button type="button" onClick={() => setRoleModal(false)}><X className="w-4 h-4" /></button></div>
            <input required placeholder="Nama Jabatan / Role (misal: Supervisor Outlet)" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Deskripsi tanggung jawab" value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRoleModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white">Simpan Role</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

interface BranchesProps {
  tenant: Tenant;
  member: TenantMember;
  branches: Branch[];
  sales: Sale[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
}

export function BranchesModule({ tenant, member, branches, sales, canManage, onRefresh }: BranchesProps) {
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', address: '', phone: '', managerName: '' });
  const [busy, setBusy] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const br: Branch = {
        id: makeId('br'),
        code: form.code.trim() || `CBG-${String(branches.length + 1).padStart(2, '0')}`,
        name: form.name.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        managerName: form.managerName.trim(),
        status: 'active',
        isMain: false,
        createdAt: now,
        updatedAt: now,
      };
      await upsertTenantDoc(tenant.id, 'branches', br);
      await logAudit(tenant.id, { uid: member.uid, name: member.displayName, role: member.roleName }, 'BRANCH_CREATED', 'branches', `Menambah cabang ${br.name}.`, br.id);
      setForm({ code: '', name: '', address: '', phone: '', managerName: '' });
      setModal(false);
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
            Manajemen Cabang
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {branches.length} lokasi cabang terdaftar · Konsolidasi laporan otomatis
          </p>
        </div>
        {canManage && (
          <button onClick={() => setModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-medium self-start">
            <Plus className="w-4 h-4" />
            Tambah Cabang
          </button>
        )}
      </div>

      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {branches.map((b) => {
          const brSales = sales.filter((s) => s.status === 'completed' && s.branchId === b.id);
          const omzet = brSales.reduce((acc, s) => acc + s.totalAmount, 0);
          return (
            <div key={b.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-slate-500">
                  {b.code} {b.isMain ? '· Cabang Utama' : ''}
                </p>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-1">{b.name}</h3>
                <p className="text-xs text-slate-500 mt-1">{b.address || 'Alamat belum diisi'}</p>
                <p className="text-xs text-slate-500 mt-0.5">PIC: {b.managerName || '—'} · {b.phone || '—'}</p>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between">
                <div>
                  <p className="text-[11px] text-slate-500">Omzet Tercatat</p>
                  <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatCurrency(omzet, tenant.currency)}
                  </p>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">{brSales.length} trx</span>
              </div>
            </div>
          );
        })}
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 space-y-3">
            <div className="flex justify-between"><h3 className="text-base font-semibold">Tambah Cabang Baru</h3><button type="button" onClick={() => setModal(false)}><X className="w-4 h-4" /></button></div>
            <input required placeholder="Nama Cabang *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Kode Cabang (opsional, misal CBG-02)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Nama Manager / PIC" value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Telepon" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <input placeholder="Alamat Lengkap" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModal(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700">Batal</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white">Simpan Cabang</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
