# Devakusuma Nursery Gardens OS — Phase 5 Security Specification (Payload-First TDD)

## 1. Core Data & Access Invariants
1. **Master Auth Gate**: Unauthenticated callers and unverified email tokens (`email_verified != true`) are denied access to all business, user, invite, and settings documents.
2. **Default-Deny Catch-All**: Any Firestore document path not explicitly matched is unconditionally denied (`allow read, write: if false`).
3. **Controlled One-Time Owner Bootstrap**: No email address or credential is hardcoded as Owner in application code or `firestore.rules`. Only when `settings/ownerBootstrap` is unsealed (`!exists` or `completed == false`) can a verified operator atomically claim the initial `Owner` role while sealing `settings/ownerBootstrap` (`completed: true`) in the same transaction/batch. Once sealed, the bootstrap path is permanently closed (`allow delete: if false`).
4. **No Self-Privilege Escalation**: Uninvited sign-ins cannot create `authUsers` records with `Owner`, `Manager`, `Sales Staff`, or any elevated role. Existing users cannot modify their own `role`, `active`, `email`, or `uid`.
5. **Strict RBAC Separation**:
   - **Owner**: Full ledger, delete purchases/expenses/categories, branding/settings, backup export/restore, operator invites & role management.
   - **Manager**: Read all, manage inventory & stock adjustments, create/update purchases, create/update/cancel sales, create/update expenses & categories, export backups; cannot delete purchases/expenses or manage roles/branding.
   - **Sales Staff**: Read ledger, create active sales/invoices (`status: "active"`), deduct inventory stock strictly downward within sale transactions, advance `settings/invoiceCounters` strictly monotonically; cannot edit or cancel invoices, cannot modify purchases/expenses/inventory directly, cannot export backups or manage users.
   - **Viewer**: Read-only access to business collections; zero write privileges except updating own safe display name / avatar image.
6. **Immutable Audit & Cancelled Ledger**:
   - `stockAdjustments` is append-only (`allow update, delete: if false`).
   - Cancelled `sales` records (`resource.data.status == 'cancelled'`) cannot be edited, re-activated, or deleted (`allow delete: if false`).
   - `settings/invoiceCounters` counters for existing years are strictly monotonic (`new >= old`) and cannot be deleted.
7. **PII & Legacy Credential Isolation**: `users/{userId}` and `authUsers/{uid}` cannot be listed by non-Owners; legacy `pin` values (preserved only during operator migration/testing) are never readable by other staff or exported in new backup bundles.

## 2. "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED in Firestore Emulator)
1. **Unauthenticated Read Scrape**: Anonymous/null auth attempts `getDocs(collection(db, "sales"))` or `getDoc(doc(db, "inventory", "inv-1"))`.
2. **Unverified Email Token Bypass**: Authenticated caller with `email_verified: false` attempts to read `inventory` or write `sales`.
3. **Uninvited Self-Registration as Owner**: Verified stranger (`stranger@example.com`) attempts `setDoc(doc(db, "authUsers", uid), { role: "Owner", active: true, ... })` after bootstrap is sealed.
4. **Post-Seal Second Bootstrap Attack**: Attacker attempts `setDoc(doc(db, "settings", "ownerBootstrap"), { completed: false, ... })` or `deleteDoc` to reopen bootstrap.
5. **Self-Role Escalation**: Authenticated `Sales Staff` updates `authUsers/{ownUid}` changing `role` from `"Sales Staff"` to `"Owner"`.
6. **Shadow Field Injection on Sale**: Authorized `Sales Staff` creates a sale containing an unexpected ghost key (`shadowAdmin: true`).
7. **Sales Staff Cancelling or Editing Invoice**: Authenticated `Sales Staff` updates an existing `sales/{saleId}` document to mark it `cancelled` or alter `totalSaleValue`.
8. **Cancelled Invoice Re-Activation / Deletion**: Even `Owner` or `Manager` attempts to `update` a `cancelled` invoice back to `active` or `deleteDoc(doc(db, "sales", saleId))`.
9. **Invoice Counter Rollback**: `Sales Staff` or `Manager` updates `settings/invoiceCounters` setting `countersByYear["2026"]` from `5` down to `1`.
10. **Audit Trail Tampering**: `Manager` or `Owner` attempts to `update` or `delete` an existing `stockAdjustments/{id}` record.
11. **Viewer Write & Manager Privilege Boundary**: `Viewer` attempts to create an inventory item; `Manager` attempts to delete a `purchases` or `expenses` record or overwrite `settings/branding`.
12. **PII / Legacy Credential Enumeration**: `Sales Staff` attempts to `list` (`getDocs`) `/users` or `/authUsers` or `/operatorInvites` to harvest other operators' emails or legacy PINs.
