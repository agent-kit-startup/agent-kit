---
name: cursor-skills-integrations
description: Kit guidance for integrations (webhooks, queues, third-party APIs): timeouts, idempotency, signed webhooks, one adapter per vendor.
version: 0.2.0
category: integrations
---

# Integrations (webhooks, queues, external services)

- **Assume the other side fails.** Set a timeout on every call, retry a bounded number of times with backoff and jitter, and have a fallback.
- **Webhooks:** verify the signature, answer `2xx` fast and process asynchronously, dedupe by event id, tolerate replays and out-of-order delivery.
- **Consumers are idempotent.** Treat queues as at-least-once.
- **One adapter per vendor.** Validate inbound payloads at that boundary and map them to internal types; vendor types do not leak inward.
- **Version payloads** you emit; additive changes only within a version.
- **Credentials** live in the environment or a secret manager, one set per environment, rotated.
- **Trace across hops** with a correlation id. Log outcome and latency, not payloads with personal data.
- **Data stays with its owner.** No cross-service reads of another service's tables.
