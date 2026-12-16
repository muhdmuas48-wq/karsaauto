# Security Specification & Payload-First Security TDD

## 1. Data Invariants
1. **Identity Integrity**: Every `vehicles` create must set `sellerId == request.auth.uid`, every `bookings` create must set `userId == request.auth.uid`, and every `saved_vehicles` create must set `userId == request.auth.uid`.
2. **PII Isolation**: `bookings` documents contain buyer phone numbers (`buyerPhone`) and names (`buyerName`); read (`get`/`list`) is strictly restricted to the owning `userId` or a verified dealership `isAdmin()`. `vehicles` contains zero PII.
3. **Immutable Ownership & Timestamps**: `sellerId`, `userId`, `createdAt` are immutable after creation. All `createdAt` and `updatedAt` fields must match `request.time`.
4. **Terminal State Locking**: Once a vehicle reaches `status == 'sold'` or a booking reaches `status in ['cancelled', 'completed']`, subsequent non-admin updates are rejected.
5. **Action-Scoped Updates**: Non-admin updates use `affectedKeys().hasOnly(...)` to restrict buyers to cancelling pending/confirmed bookings and sellers to editing pricing/mileage/location/description/status on their own non-sold vehicles.
6. **Path & Payload Bounding**: All document IDs match `^[a-zA-Z0-9_\-]+$` with length `<= 128`. All strings and arrays have explicit `.size()` limits.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Malicious Payload / Operation | Expected Result |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `vehicles` | Identity Spoofing | `create` with `sellerId: "other_user_uid"` | `PERMISSION_DENIED` |
| 2 | `vehicles` | Shadow Field Injection | `create` with extra field `isFeaturedPaid: true` | `PERMISSION_DENIED` |
| 3 | `vehicles` | State Shortcutting | `create` with `status: "sold"` directly on creation | `PERMISSION_DENIED` |
| 4 | `vehicles` | Client Timestamp Forgery | `create` with `createdAt: Timestamp.fromDate(new Date('2020-01-01'))` | `PERMISSION_DENIED` |
| 5 | `vehicles` | Unbounded Array Poisoning | `create` with `highlights: [10 items]` or `highlights: [12345]` | `PERMISSION_DENIED` |
| 6 | `vehicles` | ID Poisoning | `create` with `vehicleId: "bad/id..with$chars"` or 150-char ID | `PERMISSION_DENIED` |
| 7 | `vehicles` | Terminal State Mutation | `update` by seller when existing `status == "sold"` | `PERMISSION_DENIED` |
| 8 | `bookings` | PII Blanket Read | `get` or `list` `/bookings` without `where('userId', '==', uid)` by non-owner | `PERMISSION_DENIED` |
| 9 | `bookings` | Privilege Escalation | `update` by buyer trying to set `status: "confirmed"` | `PERMISSION_DENIED` |
| 10 | `bookings` | Email Spoofing | Request with `email: "muhdmuas51@gmail.com"` and `email_verified: false` | `PERMISSION_DENIED` |
| 11 | `saved_vehicles` | Cross-User Bookmark Delete | `delete` `/saved_vehicles/{id}` where `existing().userId != request.auth.uid` | `PERMISSION_DENIED` |
| 12 | `admins` | Self-Assigned Admin | `create` `/admins/{myUid}` with `{ role: "admin" }` | `PERMISSION_DENIED` |
