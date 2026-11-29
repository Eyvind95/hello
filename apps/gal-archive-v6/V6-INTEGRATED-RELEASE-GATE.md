# V6.1.0 — single integrated release gate

This branch is a candidate, not a production release. No intermediate website versions are published. The existing site remains V6.0.5 while the integrated changes are verified.

## Local changes

- Personal gallery: verified archaeology bundles with a separate source manifest, preview, explicit backup confirmation, compare-and-commit, and readback.
- Live gallery: assistant-recorded generation and turn JSON with immutable hashes; exact attachment bytes; opt-in read-only directory connection where supported. These are not proof of platform delivery. No external service is contacted.
- Restore account-scoped main tools and shared navigation and reading layout.
- Automatic canonical-cycle synchronization has an explicit opt-in, account and provider checks, common-version hashes and conflict stop. Never run the old V5 unscoped sync path.
- The automatic cloud client currently covers canonical cycle records only, not worlds, handover documents, personal archives, live files, or all other stores. Do not describe it as full all-store cloud recovery.

## Firebase gate (authorized operator only)

1. Confirm actual Firebase project, region, billing and App Check registration. Review the existing production rules and ensure direct client access to isolated generation documents is denied; preserve unrelated application rules. Do not deploy the standalone emulator rules.
2. Preserve existing local and cloud data and independently identify each account and its legacy data. Reconcile per-cycle source counts and hashes; do not rename, delete or migrate legacy paths automatically.
3. Run `node apps/gal-archive-v6/prepare-cloud-deployment.cjs REGION PROJECT_ID` from the checked-out candidate. It creates a temporary Functions package only. Review its source, install/lock dependencies, validate runtime project configuration and run a restricted test deployment. It defaults to disabled. Do not deploy other Functions or Firestore rules.
4. Only after explicit operational approval, set `GAL_ARCHIVE_V6_CLOUD_ENABLED=true` in the Functions environment and deploy only this function/codebase from that reviewed package. Assign the dedicated `galArchiveV6Cloud: true` custom claim only to explicitly authorized Google accounts while preserving their unrelated claims. Never publish credentials or service-account keys.
5. Configure the matching public App Check site key and exact endpoint/CSP allowlist. Activate the frontend only after an authorized two-account test and a denied unauthorized-account test. Check both upload and download, conflicting edits, interrupted writes, revoked claims, account switches, data sizes and readback. Verify older cloud records are preserved.
6. All-store synchronization and legacy migration require implementation and independent end-to-end acceptance; do not claim completion on the basis of the current cycle-only callable.
7. Run full CI and actual device/browser acceptance; then update website/cache versions to V6.1.0 together, merge and verify the actual deployed site. Do not release a partially enabled candidate as complete.
