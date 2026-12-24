# PV2 Retail — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every retail record resides under `/tenants/{tenantId}/...`. Access requires an active membership document at `/tenants/{tenantId}/members/{request.auth.uid}` (or verified PV2 platform admin status for platform views).
2. **No Self-Assigned Roles**: A user creating a membership doc can only create their own `owner` doc atomically during tenant creation when `getAfter(/tenants/{tenantId}).data.ownerUid == request.auth.uid`. Regular members cannot modify `roleId`, `roleName`, `branchScope`, `branchIds`, or `status`.
3. **Immutable Audit & Ledger Records**: `stockMovements`, `journalEntries`, and `auditLogs` are append-only (no update/delete from non-platform clients).
4. **PII Isolation**: `/userProfiles/{uid}` is readable and writable strictly by `request.auth.uid == uid` (or verified platform admin).
5. **Verified Identity**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
6. **Balanced Financial Integrity**: Double-entry journal entries must have `totalDebit >= 0`, `totalCredit >= 0`, and `totalDebit == totalCredit`.
7. **Server-Side AI Proxy**: Gemini API key stays strictly on the Express server (`/api/ai/assistant`). Requests verify a Firebase ID token against Google's public JWKS before invoking Gemini.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: Authenticated user in Tenant A attempts `get` on `/tenants/tenant_b/sales/inv_001`.
2. **Shadow Field Injection on Tenant Create**: User creates tenant with extra undocumented field `isVerified: true`.
3. **Privilege Escalation**: Cashier attempts `update` on `/tenants/t1/members/{selfUid}` changing `roleId: "owner"`.
4. **Unverified Email Admin Spoof**: Token with `email: "tidaktauya01@gmail.com"` and `email_verified: false` attempts to list `/tenants`.
5. **Orphaned Sale Injection**: User creates sale in `/tenants/t1/sales/s1` with `cashierUid: "other_user_uid"`.
6. **ID Poisoning**: User attempts `create` on `/tenants/t1/products/{1500_char_junk_id}`.
7. **Negative Price / Value Poisoning**: User attempts to update product with `sellPrice: "free"` (wrong type) or huge description > 500 chars.
8. **Unbounded Array Attack**: User writes `items` array with 51 entries on `/tenants/t1/sales/s1`.
9. **Audit Log Tampering**: User attempts `update` or `delete` on `/tenants/t1/auditLogs/log_1`.
10. **Unbalanced Journal Injection**: User creates `/tenants/t1/journalEntries/je_1` with `totalDebit: 500000, totalCredit: 100000`.
11. **Terminal State Bypass**: User attempts to edit a `voided` sale back to `completed`.
12. **Blanket List Scraping**: Unauthenticated user or non-member attempts `list` on `/tenants/t1/customers`.
