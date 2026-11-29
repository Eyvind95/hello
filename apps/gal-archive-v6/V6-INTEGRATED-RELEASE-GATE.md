# V6.1.0 — integrated release gate (direct Firestore revision)

This branch remains a candidate; no intermediate website release. Existing V6.0.5 stays deployed until acceptance.

## Architecture decision

Following review of V5.164 and the owner-supplied rules, the private gallery uses the existing Firebase Auth and browser Firestore SDK, not Cloud Functions. The new namespace is `galArchive/{uid}/v6Sync/library/rows/{identity}` with versioned parts beneath it. The current recursive UID rule covers this namespace. No rule changes, App Check registration, custom claims, billing upgrade, Cloud Functions deployment or old-cloud writes are required for this design. The previous callable implementation is retained as an inactive development reference only.

The current rule permits the authenticated owner to write their own data directly; the version and integrity checks are application-level safeguards, not immutable enforcement against another client using the same UID. Separate UID access remains enforced by Firestore rules. Firestore usage and storage quotas apply; prior versions are retained, so storage grows.

## Acceptance

- Keep canonical and all nine logical storage zones isolated by UID. Reuse the lossless GAB row codec, including PDF/image Blob bytes. The codec has bounded memory/size limits; never truncate.
- Server reads, staged version chunks, SHA-256 readback, transaction compare-and-publish, common baseline, no silent delete or overwrite on divergent edits. Per-record transactions, not an atomic all-store snapshot. Preserve prior generations and recover from interrupted operations.
- Old cloud paths `galArchive/{uid}` and `users/{uid}` are read-only recovery sources; compare actual original records, supplement missing records only, preserve differences, never delete old data. Check all applicable old formats and PDF chunks before production acceptance.
- Existing archaeology import, live conversation generations, exact attachments, gallery layout, and restored main tools must pass regression acceptance.
- Test the actual rules in an emulator: A/B and unauthenticated access, multipart, interrupted staging, concurrent publication, conflict detection, legacy import and readback. Test the actual browser integration, including switching accounts and sync while editing.
- Verify real-account access and device behavior with authorized operator, including first backup, real quota/capacity and both directions. No synthetic test is a substitute for the actual site.
- Only after integrated acceptance, update all website/cache versions to V6.1.0, merge, and verify the deployed pages.

## Operator note

Stop the previous V6-CLOUD-DEPLOY-002 callable/App Check deployment plan. Do not alter any already-existing function, project rules, API or billing configuration in order to roll it back. Report any operations already performed. The callable package generator remains an inactive artifact, not the selected deployment path.

## Release decision — 2026-11-29

The owner explicitly approved publishing V6.1.0 before full device acceptance. Prior candidate `dce260bbe982b2716456e0c2a03934334964b855` passed both CI workflows. Operator-reported isolated verification: 9 Chromium/core checks and 1 Firestore emulator check passed. Official-cloud admin read-only inventory: 3 worlds, 25 cycles, 8 handover threads, 15 handover entries, 1 attachment and 1 deletion marker. Actual website Google login and server SDK read, timeline device check, cloud image roundtrip and desktop/mobile visual review remain unverified. Release requires the final version-bump CI to pass. Scanner V0.10.108 remains unchanged, including legacy archiveIngest dependency; Spark compatibility and actual storage quota remain unverified. Do not downgrade billing or delete resources solely because of this release. Callable galArchiveV6Cloud remains disabled; direct Firestore is the selected path. No production data migration is performed by merging the website.
