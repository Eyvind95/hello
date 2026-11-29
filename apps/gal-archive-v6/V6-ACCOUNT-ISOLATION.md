# V6-D-011 account isolation release gate

User requirement: same website, separate Google UID; a new account sees no imported archive, the existing owner retains normal read/edit/import/export/sync of their own data. Public GitHub ships code only. Never prefill owner data or UID in code.

## Existing exposure inventory
- Main archive: gal-reincarnation-archive (cycles/worlds), currently fixed name; refresh reads all.
- Handover: gal-archive-handovers-v1 (threads/entries/deletes); includes blobs.
- Time machine: gal-archive-time-machine (snapshots).
- V6 heart preview, two candidate databases, two tribute databases: fixed names; currently file-selection development galleries without auth.
- Predecessor original-chat library: gal-predecessor-chat-library-v1 (raw/classes), including source blobs and classifications.
- Also audit all remaining entry points, all other localStorage/sessionStorage/Cache Storage keys, backup/export, async file previews, object URLs, extension bindings and service worker offline behavior. The list above is not exhaustive.
- Firestore repository rule remains /galArchive/{uid}/{path=**} auth.uid==uid; deployed rules unverified. Emulator D010 is not the release rule set.

## Phase 1 (this commit)
Shared UID+zone namespace and revocable session with live UID check, synchronous onClear, close handles/abort transactions on identity change, atomic store operations, stale async rendering rejection. Nine known namespace schema drafts; never opens old DB. Tested with synthetic accounts, not real auth. No changes to existing page startup or stores. Account names are namespace separation, NOT cryptographic access control against same-origin script/devtools or an attacker controlling the browser. No anonymous private storage.

## Required before release
1. Wire authenticated session before any main/gallery storage reads; initial auth unknown/denied fail closed; gate all pages incl direct deep links and cached HTML. Clear rendered data, file inputs, URLs, selected records, modals and async results on identity change. Make session-bound operations explicit, never reuse a global db after await.
2. Preserve original DBs byte-for-byte. No auto-adoption by first signed-in account. Inventory/export for the verified existing owner, verify expected UID via existing private account evidence, require explicit owner selection/confirmation; import with backup and exact verification, retain originals. A local unbound backup alone is not proof of UID ownership. Do not put real UID or content in Git. Reconcile collisions, not overwrite. If offline auth is unavailable, show locked view; known authenticated offline session may read only its own scoped cache.
3. Keep existing Google owner read/edit rights and normal workflow; trusted cloud emulator experiment is not selected production architecture. Verify actual auth and remote paths, lock/cancel stale sync before and after every await and bind uploads to same UID. No cross-account writes. Test real Firebase auth in isolated environment, two accounts, new profile, same profile switch/logout, multi-tab, offline, PWA old versions, export/migration/rollback across all three galleries. Treat older clients and local caches as migration risks.
4. Existing user must not lose local-only history. Production release remains blocked until complete migration/readback and account-isolation acceptance. No main merge, production Firestore rules, or writes under this phase.

## Phase 2A (D012): atomic compatibility boundary
Existing main archive has five direct IndexedDB transactions and two cloud comparePut routes in addition to the generic operation helper. Added account-token atomicUpdate: read snapshots and synchronous planner in the same strict transaction, detached copies, validated writes, no raw handle, no-op result, revocation and abort handling. This is a prerequisite for preserving existing merge/CAS semantics without opening an unscoped DB. Browser regressions cover real multi-store updates, failed second write, invalid write plan, CAS concurrency, no-op and revocation. Not yet connected to production pages or Firebase. Auth lifecycle, page/async state clearing, scoped main and gallery adapters and verified legacy migration remain release blockers.

## Phase 2B (D012): auth lifecycle and canonical adapter
D012A browser suite 11/11, all three CI jobs and website CI passed. Added createLifecycle for auth observer integration: no read before resolved identity, synchronous clear on switch, pending session inaccessible, immutable lease, original token guards before/after awaits, stale load refusal, lock/dispose. Added canonical lease adapter for consistent cycles/worlds snapshots, legacy merge callback, compare-and-replace, single-cycle review updates, atomic multi-store import with duplicate ID rejection. Browser synthetic account tests exercise all routes and stale delayed callbacks, new account empty, A restored after B, pending auth and logout. Still a staged adapter, not wired into production HTML; caller must capture lease before asynchronous input and revalidate before DOM/remote side effects. Same-origin naming is not malicious-script protection. Actual Firebase auth, UI cleanup, legacy migration, all gallery adapters, cloud writes and release remain blocked.
