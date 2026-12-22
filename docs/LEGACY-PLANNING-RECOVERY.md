# Aidex: reviewed recovery of unfunded plans

The legacy Next app read and wrote its process working directory's **data/store.json**.
It also silently seeded data when that file could not be read. A repo snapshot,
development checkout, or previous deployment's function bundle is not proof of
the last authoritative data. Ask the operator for a private snapshot of that
working directory, any trusted offline export, or the original volume and
workdir. Do not use files from an unrelated Oracle account or service. Record
host/deployment, path, timestamp, permissions and checksum before importing.
No verified live snapshot is present in this repository.

The historic password format is scrypt and structurally compatible with the new
verifier. Do **not** migrate it automatically: the old service accepted demo
accounts, and old contact/profile values do not prove ownership. Never restore
old sessions, password hashes, bank/KYC/provider/wallet fields, withdrawals,
payouts or contribution ledger entries from a prototype store.

## Public repository incident

The tracked runtime snapshot was removed from this review branch only. That does
not erase it from main, older commits, forks, clones, caches, or deployment
artifacts. Do not send the file, print its values, use the historical records
as fixtures, or bring it into a commit. Keep any authoritative backup separate
and private.

Repository owner: **restrict the repository or make it private first** to reduce
further public access. Review exposure privately; revoke confirmed real legacy
sessions and exposed credentials, require password resets for affected accounts
without treating password changes as session revocation, and assess confirmed
bank or identity-field exposure under the applicable incident process. Do not
publish affected records in an issue or log. After access is contained, review
main, deployment artifacts, clones and forks; coordinate any history cleanup
with GitHub Support and collaborators. Access restriction or a history rewrite
cannot recall previously downloaded copies. No history has been rewritten here.

## Offline triage

Keep exports and owner mappings outside the checkout, with owner-only access.
Run **node scripts/recover-plans.mjs /private/path/to/verified-export.json**.
This prints only counts, works without account/database credentials, and does not
write data. A candidate is an active/paused individual plan with a known unique
owner, valid dates/amounts and no group, ledger, funding or virtual-account data.
Excluded plans need manual reconciliation. A plan with money movement, including
anything ambiguous, must not appear as a zero-balance recovered plan.

Independently check ownership using trusted records or a verified communication
channel not taken from the untrusted export. Have that owner establish a
new account in an authorized isolated preview (do not handle their password).
The authorized admin can privately review the export's relevant ID fields and
destination IDs. Save a private mapping JSON with restrictive permissions:

    {
      "source": "verified-archive-identifier",
      "plans": [
        {
          "legacyGoalId": "old-goal-id",
          "legacyOwnerId": "old-owner-id",
          "destinationAccountId": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
          "ownerProof": "independently-verified"
        }
      ]
    }

Keep the same source label and a single one-to-one owner mapping across all
batches from one original data store. Validation is per batch. Do not
mark any row verified from this export alone. Run the same command with
**--review /private/path/to/mapping.json** to validate eligibility and one-to-one
owner mappings without writes. Confirm the destination separately.

Use **--apply /private/path/to/mapping.json** only with
**AIDEX_FALLBACK_IMPORT_CONFIRM=reviewed-plans-only** and
**AIDEX_FALLBACK_IMPORT_URL** pointing to the separate authorized *aidex_fallback*
database after **0001_isolated_fallback.sql**. The connection role must have the
minimum read rights needed on accounts/goals and insert rights on goals. Do not
run competing imports or use production credentials. Each batch is atomic.
Recovered plans get new IDs; old links will not work. Reruns do not overwrite
edited plans. Verify the recovered plans using both the mapped owner's session
and an unrelated account before concluding access is correct.

This tool does not restore balances, linked banks, users without verified
ownership, or payments. Such claims require the authoritative backups/ledger,
a separate controlled reconciliation, and a payment integration review.
