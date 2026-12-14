# Publishing

Versions follow [Semantic Versioning](https://semver.org). Exit codes and JSON fields are part of the public contract: removing or renumbering one is a major change.

## One-time setup

1. Create the public GitHub repository `cormak-cli` and push the contents of this folder to `main`.
2. Publish the first version by hand from a clean checkout: `npm login`, then `npm ci && npm publish --access public`.
3. On npmjs.com open the `cormak-cli` package → Settings → Trusted Publisher and add GitHub Actions:
   repository `ecabpro-sudo/cormak-cli`, workflow `release.yml`, environment `npm`. No npm token is needed after that.

## Release

```bash
npm version patch            # or minor / major; updates package.json
# update src/version.ts and CHANGELOG.md to the same version
npm test
node scripts/check-pack.mjs  # tarball has no tests, sources or secrets
git push --follow-tags
```

The `Release` workflow checks that the tag matches `package.json`, runs the tests, publishes through Trusted Publishing (with provenance) unless the version is already on npm, and creates a GitHub release from the matching `CHANGELOG.md` section.

Manual publish, if needed: `npm publish --access public` from a clean checkout after `npm test`.

## After publishing

```bash
npm view cormak-cli version
npx cormak-cli@latest --version
npx cormak-cli@latest models --kind 3d
```
