# MMORPG Trade v1 Spec

- **Title**: MMORPG Trade v1
- **Owner**: TBD
- **Status**: Draft
- **Target Release**: v1
- **Created**: 2026-02-05
- **Last Updated**: 2026-02-05

## Context
We need a first-pass trading system for an MMORPG that allows two players to exchange items and currency safely. The design must prevent item loss, dupes, and race conditions, support cancellations, and provide clear auditability.

## Requirements
### Functional
- Players can initiate a trade with another player in the same zone.
- Both players can offer items and/or currency (gold).
- Trades complete only when both players explicitly accept.
- Any change to an offer resets acceptance for both players.
- Either player can cancel the trade at any time before completion.
- System validates ownership, item tradability, and currency balance at accept time and at final commit.
- Inventory updates are atomic; no partial transfers.
- Trade produces an auditable record with before/after snapshots.

### Non-Functional
- Server-authoritative; clients cannot commit trades.
- Consistent under concurrent actions and disconnects.
- Idempotent finalize endpoint to avoid double-commit.
- P95 trade latency under 300ms for same-zone players.
- Log and metric coverage for trade lifecycle.

## Domain Model
### Entities
- **Player**: id, name, zoneId
- **Item**: id, ownerId, templateId, stackSize, tradable
- **Inventory**: playerId -> items[], gold
- **TradeSession**: id, playerAId, playerBId, zoneId, status, createdAt, updatedAt
- **TradeOffer**: tradeId, playerId, items[], gold, acceptedAt?
- **TradeAudit**: id, tradeId, beforeSnapshot, afterSnapshot, createdAt

### Statuses
- `PENDING`: created, no offers yet
- `ACTIVE`: at least one offer
- `ACCEPTED`: both accepted, awaiting commit
- `COMPLETED`: committed
- `CANCELLED`: cancelled by player or system
- `EXPIRED`: timed out or disconnect

## API Contracts
### Create Trade
`POST /trades`
- Request: `{ targetPlayerId }`
- Response: `{ tradeId, status }`
- Errors: `PLAYER_NOT_FOUND`, `INVALID_ZONE`, `TRADE_ALREADY_ACTIVE`

### Update Offer
`PUT /trades/{tradeId}/offer`
- Request: `{ items: [{ itemId, quantity }], gold }`
- Response: `{ status, offerVersion }`
- Errors: `NOT_PARTICIPANT`, `ITEM_NOT_OWNED`, `ITEM_NOT_TRADABLE`, `INSUFFICIENT_GOLD`
- Behavior: any change resets both acceptances and bumps offerVersion.

### Accept Trade
`POST /trades/{tradeId}/accept`
- Request: `{ offerVersion }`
- Response: `{ status }`
- Errors: `STALE_OFFER`, `NOT_PARTICIPANT`, `VALIDATION_FAILED`

### Cancel Trade
`POST /trades/{tradeId}/cancel`
- Response: `{ status: "CANCELLED" }`

### Finalize Trade (server-only)
`POST /trades/{tradeId}/finalize`
- Request: `{ idempotencyKey }`
- Response: `{ status: "COMPLETED" }`
- Errors: `NOT_ACCEPTED`, `ALREADY_FINALIZED`, `VALIDATION_FAILED`

## Edge Cases
- Player disconnects after accepting: trade expires after timeout and rolls back.
- Item stack split or destroyed while trade open: accept fails with validation error.
- Concurrent inventory change: validation at finalize prevents dupes.
- Gold offer exceeds balance due to other spend: accept/finalize fails.
- Duplicate finalize calls: idempotent response.
- One player cancels while other accepts: cancel wins if earlier timestamp.

## Acceptance Criteria (AC)
- Trade completes only when both players accept the same offerVersion.
- Any offer change resets acceptance for both players.
- Items and gold transfer atomically with no partial state.
- Trade cannot finalize if either player lacks items/gold at finalize time.
- Audit record exists for every completed trade.
- Cancelled/expired trades do not modify inventories.

## Test Plan
### Unit
- Offer versioning and acceptance reset logic.
- Validation of item ownership and tradability.
- Idempotent finalize behavior.

### Integration
- Full happy-path trade with items + gold.
- Cancel before accept.
- Accept then modify offer then accept.
- Finalize fails when inventory changed mid-trade.

### Load
- Simulate 1k concurrent trades per zone; verify latency and consistency.

## Rollout
- Feature flag: `trade_v1`.
- Start with one zone; monitor errors and latency.
- Enable globally after 48 hours of stable metrics.
- Add alerting on finalize failures >2%.
