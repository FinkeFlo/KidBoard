# ADR-0007: Tooling, CI, release and dependency updates

- Status: accepted
- Date: 2026-11-22

## Decision
* **Lint/format:** ESLint 9 flat config (`typescript-eslint` strict-type-checked,
  `eslint-plugin-react-hooks`, `eslint-plugin-jsx-a11y`, `eslint-plugin-react` for
  `no-danger`, `eslint-plugin-simple-import-sort`), Prettier 3 +
  `prettier-plugin-tailwindcss`, EditorConfig.
* **Git hooks:** lefthook (single binary, no `.husky` scripts) running Prettier/ESLint on
  staged files and commitlint (`@commitlint/config-conventional`) on commit-msg. The
  structural rules (type, subject, blank line) are errors because release-please reads
  them; the pure length limits (header, body and footer lines, 100) only warn since
  2026-12-07, so a header a few characters too long does not block a commit.
  Chosen over husky + lint-staged: one tool, one config file.
* **CI:** GitHub Actions – pnpm install with cache, lint, typecheck, test, build,
  Playwright smoke (Chromium), gitleaks secret scan. Third-party actions pinned to commit
  SHAs with version comments.
* **Release:** release-please (single version for the repo, Conventional Commits →
  `CHANGELOG.md`, GitHub release + tag). Changesets is aimed at publishing many npm
  packages, which KidBoard does not do.
* **Dependencies:** Dependabot (built into GitHub, no app install needed), weekly,
  grouped (dev tooling, React, TanStack Query, Cloudflare, GitHub Actions). Renovate
  considered; requires installing an app on the account.
  * Packages that share a transitive dependency with private types (TanStack Query →
    `@tanstack/query-core`) must be in one group; split PRs fail on a duplicated
    `query-core` (lesson from the 2026-12-05 backlog, PRs #14–#16).
  * Triage of a failing or conflicting Dependabot PR: all PRs touch `pnpm-lock.yaml`, so
    serial merges re-run CI after every rebase. Merge the branches locally into `main`,
    resolve the lockfile by taking `main`'s and running `pnpm install`, make sure
    `pnpm-lock.yaml` holds one version per coupled package family, run the full gate,
    push. GitHub marks the PRs merged or Dependabot closes them as obsolete.
  * A grouped tooling bump can add lint rules (typescript-eslint 8.74 flagged the
    deprecated zod `message` option): fix the code in the same commit, never relax the rule.
* **Branch protection on `main`** (amendment 2026-12-06, state as applied and read back
  with `gh api repos/FinkeFlo/KidBoard/branches/main/protection`):
  * Required status checks: "Lint, typecheck, test, build", "E2E smoke tests",
    "Screenshots", "Secret scan (gitleaks)"; `strict` (branch must be up to date) off.
    CodeQL is deliberately not required: it is skipped on some runs.
  * Pull request required with 0 approvals; conversation resolution required; force pushes
    and branch deletion forbidden.
  * `enforce_admins` off: the maintainer (admin) can still push directly to `main` until
    v1.0.0, and can merge a release PR whose checks have not run yet (for PRs opened with
    the `GITHUB_TOKEN` the `pull_request` runs wait for "Approve workflows to run", see
    `docs/RELEASING.md`).
  * Enforcing the rules for admins and switching to the PR workflow come after v1.0.0.
