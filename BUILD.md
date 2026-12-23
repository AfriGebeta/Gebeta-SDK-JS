# Build and Development Guide

## Setup

Install dependencies for all packages:

```bash
npm install
```

## Building

### Build all packages

```bash
npm run build
```

### Build only the API package

```bash
npm run build:api
```

The API package outputs:

- JavaScript files: `packages/api/dist/*.js`
- TypeScript declarations: `packages/api/dist/*.d.ts`

## Linking Workspace Packages

After building the API package, other packages in the monorepo can reference it via workspace linking:

```bash
npm run link
```

This builds the API package and ensures all workspace dependencies are properly linked.

## Linting

### Lint all packages

```bash
npm run lint
```

### Fix linting issues automatically

```bash
npm run lint:fix
```

### Lint only the API package

```bash
cd packages/api
npm run lint
```

## Formatting

### Format all files

```bash
npm run format
```

### Check formatting (without fixing)

```bash
npm run format:check
```

## Type Checking

### Type check all packages

```bash
npm run typecheck
```

## CI Checks

Run all CI checks locally:

```bash
npm run ci
```

This runs:

1. ESLint
2. Prettier format check
3. TypeScript type checking

## Clean Build Artifacts

```bash
npm run clean
```

## Betas

`beta/*` branches release every SDK under the npm tag `beta`. `latest` and the CDN's `current` and `v3` links stay on the stable release. Changesets is in pre mode there, so versions go `3.4.0-beta.0`, `3.4.0-beta.1` and so on. `@gebeta/react-native` 2.x also has our MapLibre fork inside.

1. Describe the change with `yarn changeset`, and pick the packages it affects.
2. If the fork or its engines changed, run `npm pack` in `gebeta-react-native-core/package` and rename the file to `native-core-<n>.tgz`. Attach it to a GitHub prerelease with the tag `native-core-<n>`, and put its SHA-256 and file name in `packages/client/react-native/native-core.sha256`. Never replace a file that was already released.
3. Push the branch. Then run the **Deploy** workflow from that branch with the target `npm-beta`.

Plain HTML pages can use `https://tiles.gebeta.app/static/releases/<version>/gebeta-maps.umd.js`.

Before merging into `main`, run `yarn changeset pre exit`.
