# Contributing to OpenCAP AI Chat Studio

Thank you for your interest in contributing! This document explains how to set up your environment, submit changes, and meet the quality bar expected for contributions.

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Getting Started](#getting-started)
- [Development Workflow](#development-workflow)
- [Branch & PR Rules](#branch--pr-rules)
- [Pre-PR Checklist](#pre-pr-checklist)
- [Tests & Lint](#tests--lint)
- [Reporting Issues](#reporting-issues)
- [Security Vulnerabilities](#security-vulnerabilities)

---

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you agree to uphold it. Please report unacceptable behaviour to the maintainers.

---

## Getting Started

### Prerequisites

| Tool | Minimum version | Notes |
|------|----------------|-------|
| Node.js | 18.x | v20 LTS recommended |
| npm | 9.x | bundled with Node.js |
| SAP CDS DK | latest | `npm install -g @sap/cds-dk` |
| Visual Studio Build Tools | 2022 | Windows only – required for SQLite native module |

### Local Setup

```bash
# 1. Fork and clone the repository
git clone https://github.com/<your-fork>/opencapai-chat-studio.git
cd opencapai-chat-studio

# 2. Install dependencies
npm install

# 3. (Optional) Configure AI Core credentials
cp .env.example .env
# Edit .env with your AICORE_ENDPOINT, AICORE_RESOURCE_GROUP, AICORE_TOKEN
# and a generated ENCRYPTION_KEY:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 4. Start the development server with hot-reload
npm run watch
```

The application will be available at:
- **UI**: http://localhost:4004/webapp/index.html
- **API / OData**: http://localhost:4004/odata/v4/chat

### Initialise the local SQLite database (first run)

```bash
npm run db
```

---

## Development Workflow

1. **Create a branch** from `main` (see naming conventions below).
2. **Make your changes** – keep commits focused and atomic.
3. **Run quality checks** locally before pushing (see [Tests & Lint](#tests--lint)).
4. **Open a Pull Request** against `main` using the PR template.
5. **Address review feedback** – maintainers may request changes.
6. Once approved and all checks pass, a maintainer will merge the PR.

---

## Branch & PR Rules

### Branch naming

| Type | Pattern | Example |
|------|---------|---------|
| Feature | `feat/<short-description>` | `feat/multi-turn-context` |
| Bug fix | `fix/<short-description>` | `fix/token-cache-expiry` |
| Documentation | `docs/<short-description>` | `docs/deployment-guide` |
| Chore / maintenance | `chore/<short-description>` | `chore/update-dependencies` |
| Security fix | `security/<short-description>` | `security/sanitize-user-input` |

### Pull Request rules

- Target branch: **`main`**
- PRs must pass all CI checks (lint, tests, build) before merging.
- At least **one maintainer review** is required.
- Keep PRs focused – one logical change per PR.
- Update documentation if your change affects public behaviour or configuration.
- Add or update tests for any new or changed functionality.

---

## Pre-PR Checklist

Before opening a PR, verify the following locally:

- [ ] `npm run lint` passes with no errors
- [ ] `npm test` passes with no failures
- [ ] `npm run build` completes successfully
- [ ] New or changed code has corresponding tests in `tests/unit/`
- [ ] `.env.example` is updated if new environment variables are introduced
- [ ] Documentation (README, inline comments) reflects the change
- [ ] No secrets, tokens, or credentials are committed

---

## Tests & Lint

### Running tests

```bash
# Run all unit tests
npm test

# Run tests in watch mode (useful during development)
npx jest --watch
```

Tests live in `tests/unit/`. The test runner is [Jest](https://jestjs.io/) with a Node.js environment.

### Running the linter

```bash
# Check for lint errors
npm run lint
```

The linter is [ESLint](https://eslint.org/) configured in `eslint.config.js`. The configuration targets ECMAScript 2022 CommonJS with Node.js globals. The `app/webapp/` directory (SAPUI5 frontend) is excluded from linting.

### Building

```bash
# Production build (generates gen/ artefacts for SAP BTP deployment)
npm run build
```

> **Note:** The build step requires `@sap/cds-dk` to be installed globally or available in the local `node_modules/.bin/`.

### No typecheck script

This project uses plain JavaScript (CommonJS). There is currently no TypeScript compilation or `tsc` typecheck step.

---

## Reporting Issues

- **Bugs**: Use the [Bug Report](.github/ISSUE_TEMPLATE/bug_report.yml) issue template.
- **Feature requests**: Use the [Feature Request](.github/ISSUE_TEMPLATE/feature_request.yml) issue template.
- **Questions**: Use [GitHub Discussions](https://github.com/OpenCAPai/opencapai-chat-studio/discussions).

---

## Security Vulnerabilities

**Do not open a public issue for security vulnerabilities.**

Please follow the process described in [SECURITY.md](SECURITY.md) to report vulnerabilities responsibly.

---

## License

By contributing to this project, you agree that your contributions will be licensed under the [Apache License 2.0](LICENSE).