# Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Owner-Isolated Profiles (`/users/{userId}`)**: A user profile contains PII (`email`) and may only be read, created, or updated by the verified user matching `userId == request.auth.uid`.
2. **Owner-Scoped Short Links (`/links/{linkId}`)**: Every short link must declare `ownerId == request.auth.uid`, valid `https://` or `http://` destination URLs, and a strict alphanumeric/hyphen/underscore `slug` (`<= 80` chars). `ownerId` and `createdAt` are strictly immutable.
3. **Master-Gated Click Events (`/links/{linkId}/clicks/{clickId}`)**: A click event cannot exist without an existing parent link at `/links/{linkId}` owned by `request.auth.uid`, and creating a click event must atomically update the parent link's `updatedAt` in the same batch (`getAfter`).
4. **Immutable Audit Logs (`/syncLogs/{logId}`)**: Deployment/export sync logs are append-only by the verified owner (`ownerId == request.auth.uid`), with server-enforced `createdAt == request.time`.
5. **No Unverified Writes or Blanket Reads**: Every authenticated read/write requires `request.auth.token.email_verified == true`. All `list` rules enforce `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Link Create**: `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Link Create**: `ownerId: "victim-uid"` != `request.auth.uid` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection on Link Create**: extra `isAdmin: true` field -> `PERMISSION_DENIED`.
5. **XSS Scheme Injection**: `destinationUrl: "javascript:alert(1)"` -> `PERMISSION_DENIED`.
6. **Oversized ID Poisoning**: `{linkId}` > 128 chars or containing spaces/slashes -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: `createdAt` set to past client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
8. **Cross-Tenant List Scraping**: `list` `/links` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`.
9. **PII Leak Attempt**: `get` `/users/{otherUserId}` -> `PERMISSION_DENIED`.
10. **Orphaned Click Injection**: creating `/links/nonexistent/clicks/c1` without parent link or atomic batch parent update -> `PERMISSION_DENIED`.
11. **Owner Reassignment on Update**: updating `/links/{linkId}` changing `ownerId` -> `PERMISSION_DENIED`.
12. **Click Counter Tampering**: updating `/links/{linkId}` with negative `clickCount` or invalid `status` enum -> `PERMISSION_DENIED`.
