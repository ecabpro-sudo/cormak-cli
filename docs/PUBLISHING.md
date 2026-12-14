# Publishing

Versions follow [Semantic Versioning](https://semver.org). Exit codes and JSON fields are part of the public contract: removing or renumbering one is a major change.

## One-time setup

1. Create the public GitHub repository `cormak-cli` and push the contents of this folder to `main`.
2. On npmjs.com, sign in to the account that will own the package, create an **automation** access token and add it to the repository as the `NPM_TOKEN` secret in a GitHub environment named `npm`.
3. Check that the name is still free: `npm view cormak` must return 404.

## Release

```bash
npm version patch            # or minor / major; updates package.json
# update src/version.ts and CHANGELOG.md to the same version
npm test
node scripts/check-pack.mjs  # tarball has no tests, sources or secrets
git push --follow-tags
```

The `Release` workflow checks that the tag matches `package.json`, runs the tests, publishes with npm provenance and creates a GitHub release from the matching `CHANGELOG.md` section.

Manual publish, if needed: `npm publish --access public` from a clean checkout after `npm test`.

## After publishing

```bash
npm view cormak version
npx cormak@latest --version
npx cormak@latest models --kind 3d
```
