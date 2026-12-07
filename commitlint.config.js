// Conventional Commits drive release-please and the changelog, so the structural rules
// (type, subject, blank line before the body) stay errors. Pure length limits only warn:
// a header that is a few characters too long should not block a commit.
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "header-max-length": [1, "always", 100],
    "body-max-line-length": [1, "always", 100],
    "footer-max-line-length": [1, "always", 100],
  },
};
