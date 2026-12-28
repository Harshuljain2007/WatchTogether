# WatchTogether Security Specification

## Data Invariants
1. **PII Isolation**: User email addresses are stored solely in `/users/{uid}` and readable/writable only by `request.auth.uid == uid`. Public discovery uses `/publicProfiles/{uid}` which contains zero PII.
2. **Room Ownership & Role Integrity**: Only the creating user can set `hostId == request.auth.uid`. Non-hosts joining `/rooms/{roomId}/participants/{uid}` are strictly restricted to `role == 'participant'`. Only the room host may promote/demote `co-host`.
3. **Closed Room Lock**: Once a room reaches `roomStatus == 'closed'`, no further mutations to the room or new chat messages are permitted.
4. **Master Gate for Messages**: Only existing participants (or the room host) of an active room with `allowChat == true` may read or create chat messages.
5. **Immutable Timestamps & Keys**: `createdAt`, `hostId`, `roomId`, `senderId`, and `requesterId` cannot be altered after creation; timestamps must match `request.time`.
6. **Password Safety**: Room password hashes are never stored in client-readable Firestore documents; room passcodes are hashed with `scrypt` and verified server-side.

## Dirty Dozen Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. Cross-user PII read: User B attempts `GET /users/{userA}` -> DENIED.
2. Unverified write: User with `email_verified: false` attempts `CREATE /rooms/{roomId}` -> DENIED.
3. Shadow field injection: `CREATE /rooms/{roomId}` including `{ isAdmin: true }` -> DENIED.
4. Host impersonation: User B attempts `CREATE /rooms/{roomId}` with `{ hostId: userA }` -> DENIED.
5. Self-promotion: User B attempts `CREATE /rooms/{roomId}/participants/{userB}` with `{ role: 'host' }` -> DENIED.
6. Closed room mutation: Host attempts `UPDATE /rooms/{closedRoom}` -> DENIED.
7. ID poisoning: `CREATE /rooms/{1.5KB junk id}` -> DENIED.
8. Message spoofing: User B attempts `CREATE /rooms/{roomId}/messages/{id}` with `{ senderId: userA }` -> DENIED.
9. Non-member chat read: Outsider attempts `LIST /rooms/{roomId}/messages` -> DENIED.
10. Timestamp spoofing: `CREATE /rooms/{roomId}/messages/{id}` with `{ createdAt: '1999-01-01' }` -> DENIED.
11. Friendship spoofing: User C attempts `CREATE /friendships/{a_b}` with `{ requesterId: userA }` -> DENIED.
12. Value poisoning: `UPDATE /publicProfiles/{uid}` with `{ username: 12345 }` or 500-char string -> DENIED.
