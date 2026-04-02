# Security Policy

## Supported Versions

The following versions of OpenCAP AI Chat Studio currently receive security updates:

| Version | Supported          |
| ------- | ------------------ |
| 1.2.x   | ✅ Yes             |
| 1.1.x   | ⚠️ Critical fixes only |
| < 1.1   | ❌ No              |

## Reporting a Vulnerability

**Please do NOT open a public GitHub issue to report a security vulnerability.**

If you discover a security vulnerability in this project, please report it responsibly using one of the following channels:

### Option 1 – GitHub Private Vulnerability Reporting (Preferred)

Use GitHub's built-in private reporting feature:
[Report a vulnerability](https://github.com/OpenCAPai/opencapai-chat-studio/security/advisories/new)

This keeps the report confidential until a fix is available.

### Option 2 – Email
Please include in your report:
- A clear description of the vulnerability
- Steps to reproduce the issue
- The potential impact (data exposure, privilege escalation, etc.)
- Any suggested mitigations or patches (optional but appreciated)

## Response Timeline

We aim to respond to security reports according to the following schedule:

| Milestone                        | Target timeframe |
| -------------------------------- | ---------------- |
| Acknowledgement of receipt       | Within 72 hours  |
| Initial assessment               | Within 7 days    |
| Fix or mitigation available      | Within 30 days (depending on severity) |
| Public disclosure (coordinated)  | After fix is released |

## Security Considerations for Deployments

This project handles AI model credentials (tokens, OAuth2 client secrets) and conversation data. When deploying:

- **Never commit secrets** to the repository. Use environment variables or SAP Credential Store / Destination Service.
- **Use HTTPS** in all production environments.
- **Rotate AI Core tokens** regularly and use short-lived credentials where possible.
- **Enable XSUAA authentication** for production deployments on SAP BTP (configured via `xs-security.json`).
- **Restrict the `ENCRYPTION_KEY`** environment variable to trusted runtime environments only.

## Scope

This security policy applies to the source code in this repository. It does **not** cover:

- Third-party SAP services (SAP AI Core, SAP HANA Cloud, SAP BTP) — report those to SAP directly.
- Vulnerabilities in dependencies — these are tracked via Dependabot and should be reported to the upstream package maintainers.

## Disclosure Policy

We follow a **coordinated disclosure** model. We ask that you give us a reasonable amount of time to address the issue before any public disclosure. We will credit reporters in the release notes unless they prefer to remain anonymous.