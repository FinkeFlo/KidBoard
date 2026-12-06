# Releasing KidBoard

Maintainer notes for cutting a release with release-please (ADR-0007). Until v1.0.0 only
the maintainer cuts releases; `.github/workflows/release-please.yml` runs on manual dispatch
only (`workflow_dispatch`). Single version for the whole repository, tags look like `v1.0.0`,
the version lives in `package.json` and `.release-please-manifest.json` (currently `0.0.0`).

## How the release PR gets its required checks

release-please opens the release PR with the repository's `GITHUB_TOKEN`. For PRs opened or
updated by that token GitHub does create the `pull_request` runs, but leaves them in an
approval-required state: the PR shows "Approve workflows to run" and the four required
checks on `main` ("Lint, typecheck, test, build", "E2E smoke tests", "Screenshots",
"Secret scan (gitleaks)") stay pending until a user with write access approves the runs.
The earlier release PR #2 shows this (CI runs 45060257385 and 45067711400 with the
conclusion `action_required`, actor `github-actions[bot]`). The last CI run on #2 and on #4
never ran a job and was recorded as `failure` when the PR was closed.

Two things do **not** help:

- A `workflow_dispatch` run of a CI workflow on the release branch: according to GitHub's
  documentation checks from `workflow_dispatch` runs do not satisfy required status checks,
  even when they pass (the page speaks of branch rulesets; not tested here with classic
  branch protection). `ci.yml` has no such trigger and should not get one for this.
- Pushing commits to the release branch by hand: release-please rewrites that branch on
  its next run.

The release PR only changes `package.json`, the manifest and `CHANGELOG.md`; the code it
releases was already checked by CI on `main`.

## Procedure for v1.0.0

1. **Check `main`.** CI green on the latest commit, no open PRs, `pnpm audit --prod` clean,
   `gitleaks git . --redact` clean, no open Dependabot alert that reaches production code.
   The repository setting "Allow GitHub Actions to create and approve pull requests"
   (Settings → Actions → General → Workflow permissions) must be on; release-please
   cannot open the PR otherwise.
2. **Make the version explicit.** Without a hint release-please derives the first version
   itself (the earlier release PRs proposed `1.0.0`); an empty commit with a `Release-As`
   footer makes it a deliberate choice that does not depend on that default. Push it to
   `main`:

   ```bash
   git commit --allow-empty -m "chore: release 1.0.0" -m "Release-As: 1.0.0"
   git push origin main
   ```

   The footer must be in the commit body. Nothing stays in the config afterwards.
3. **Open the release PR.** Actions → release-please → Run workflow, or
   `gh workflow run release-please.yml`. A PR titled `chore(main): release 1.0.0` appears.
   Check that its version is `1.0.0` before going on.
4. **Get it through the required checks**, in this order of preference:
   - On the PR click **Approve workflows to run** and wait for the four checks.
   - If the button is missing: close and reopen the PR (a reopen by a user starts the
     `pull_request` workflows) and wait for the four checks.
   - If neither works: merge in step 5 as the repository admin with the branch-protection
     bypass (`enforce_admins` is off, see ADR-0007).
   - Optional, not set up: a fine-grained personal access token as release-please's `token`
     makes its PRs start CI by themselves.

   The first and second routes follow GitHub's documentation and the history of PR #2, but
   have not been run to the end yet. Correct this page after the first release.
5. **Merge the release PR** (any merge method). The merge commit on `main` runs CI.
6. **Create tag and GitHub release.** Run the release-please workflow once more. It sees the
   merged release PR, creates the tag `v1.0.0` and the GitHub release, and relabels the PR.
7. **After the release** (separate commits, T-28):
   - Restore the `push` trigger in `release-please.yml` (`on: push: branches: [main]`
     next to `workflow_dispatch`). From then on every release PR needs step 4.
   - Switch `CLAUDE.md` rule 5 to the PR workflow and rewrite the Dependabot triage text in
     ADR-0007 and `CLAUDE.md` accordingly. Only then consider turning `enforce_admins` on,
     and only if step 4 has worked without the bypass.
   - Start T-58 (prebuilt release package).
