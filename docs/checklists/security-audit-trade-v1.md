# Security Audit Checklist - Trade v1

Scope: MMORPG trade feature (API + persistence + integrations).

## Data Handling
- [x] No PII fields stored in trade tables (playerId only).
- [x] No logging of request bodies or headers containing player identifiers.
- [x] Audit snapshots contain only item/player IDs and gold counts.

## Authentication & Authorization
- [ ] Player identity derived from auth/session (not raw header).
- [x] Trade endpoints enforce participant checks.
- [x] Finalize endpoint is server-only (not exposed to clients).

## Input Validation
- [x] Offer item quantity > 0 and integer.
- [x] Gold amount >= 0 and integer.
- [x] OfferVersion is integer and checked for staleness.
- [x] Idempotency key required and validated.

## Consistency & Integrity
- [x] Trades finalized only when status = ACCEPTED.
- [x] Offer changes reset acceptance.
- [x] Inventory transfers happen in serializable transaction.
- [x] Ownership/tradability validated at accept and finalize.
- [x] Idempotent finalize prevents double-commit.

## Abuse & Fraud
- [ ] Rate limits for trade endpoints.
- [ ] Trade spam detection (same target/zone).
- [ ] Audit anomaly alerts (e.g., duplicate finalize or large transfers).

## Error Handling
- [x] Error codes are consistent with spec list.
- [x] No stack traces exposed in responses.
- [ ] Map all error codes to stable HTTP status mapping in API docs.

## Observability
- [ ] Security event logging (trade create, accept, finalize, cancel).
- [ ] Redaction rules for logs.
- [ ] Metrics for validation failures and idempotency collisions.

## Compliance
- [x] No PII captured in trade audit records.
- [ ] Retention policy for TradeAudit data.

Notes
- Current implementation uses `x-player-id` header for identity; replace with authenticated context before production.
- `POST /trades/{tradeId}/finalize` should be protected at the transport or service layer (server-only).
