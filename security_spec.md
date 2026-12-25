# FrameLine Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Tenant & Owner Isolation**: Every company workspace (`/companies/{companyId}`) is owned by its creator (`ownerId == request.auth.uid`). Every child entity (`clients`, `leads`, `projects`, `estimates`, `subcontractors`, `dailyLogs`) MUST belong to an existing parent company (`exists(/databases/$(database)/documents/companies/$(companyId))`), verify parent ownership via `get(...)`, and store matching `companyId` and `ownerId`.
2. **PII Isolation**: `/users/{userId}` contains personal email and account metadata and is readable only by the profile owner (`isOwner(userId)`) or a verified admin (`isAdmin()`).
3. **Self-Assigned Role Prevention**: Users creating `/users/{userId}` can only assign `role == 'owner'` and cannot elevate themselves to `admin` or alter `uid` / `role` on update.
4. **Immutable Ownership & Temporal Integrity**: `id`, `companyId`, `ownerId`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Terminal State Locking**: Once `LeadDeal.stage` is `won` or `lost`, `ConstructionProject.status` is `completed`, `EstimateBid.status` is `approved` or `rejected`, or `FieldLog.status` is `resolved`, non-admin updates are denied.
6. **Field Log Parent Verification**: Creating a `FieldLog` requires that the referenced `projectId` exists under `/companies/{companyId}/projects/{projectId}`.
7. **Strict Path & String Sizing**: All path IDs match `^[a-zA-Z0-9_\\-]+$` and `<= 128` chars; all strings have explicit `.size()` upper bounds matching `firebase-blueprint.json`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Create `/companies/comp-1/leads/lead-1` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Create**: Signed-in user `uid-a` attempts to create `/companies/comp-1` with `ownerId: "uid-b"` -> `PERMISSION_DENIED`.
3. **Self-Assigned Privilege Escalation**: Signed-in user `uid-a` creates `/users/uid-a` with `role: "admin"` -> `PERMISSION_DENIED`.
4. **Email Spoofing Admin Bypass**: User with `email: "Tshegop4@gmail.com"` and `email_verified: false` attempts admin read on `/users/uid-b` -> `PERMISSION_DENIED`.
5. **Cross-Tenant Orphaned Write**: User `uid-a` attempts to create `/companies/comp-other/leads/lead-1` where `comp-other` is owned by `uid-b` -> `PERMISSION_DENIED`.
6. **Shadow Ghost Field Injection**: User `uid-a` creates a `LeadDeal` with an extra undocumented key `isApprovedBySystem: true` -> `PERMISSION_DENIED`.
7. **ID Poisoning Attack**: User `uid-a` attempts to create `/companies/comp-1/projects/bad$id..//` -> `PERMISSION_DENIED`.
8. **Value Poisoning / Type Mismatch**: User `uid-a` updates `LeadDeal.estimatedValue` to `"one million"` (string instead of number) -> `PERMISSION_DENIED`.
9. **Denial-of-Wallet String Bloat**: User `uid-a` creates a `FieldLog` with a 50,000-character `summary` -> `PERMISSION_DENIED`.
10. **Client-Forged Timestamp**: User `uid-a` creates a `ClientAccount` with `createdAt` set to a past client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
11. **Terminal State Mutation**: Non-admin user `uid-a` attempts to update a `ConstructionProject` whose `existing().status == 'completed'` -> `PERMISSION_DENIED`.
12. **Blanket List Scraping**: User `uid-a` attempts to list `/companies/comp-b/clients` without matching `resource.data.ownerId == request.auth.uid` -> `PERMISSION_DENIED`.
