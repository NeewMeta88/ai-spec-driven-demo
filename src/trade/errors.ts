export const TradeError = {
  PlayerNotFound: 'PLAYER_NOT_FOUND',
  InvalidZone: 'INVALID_ZONE',
  TradeAlreadyActive: 'TRADE_ALREADY_ACTIVE',
  NotParticipant: 'NOT_PARTICIPANT',
  ItemNotOwned: 'ITEM_NOT_OWNED',
  ItemNotTradable: 'ITEM_NOT_TRADABLE',
  InsufficientGold: 'INSUFFICIENT_GOLD',
  StaleOffer: 'STALE_OFFER',
  ValidationFailed: 'VALIDATION_FAILED',
  NotAccepted: 'NOT_ACCEPTED',
  AlreadyFinalized: 'ALREADY_FINALIZED',
  TradeNotFound: 'TRADE_NOT_FOUND',
} as const;

export type TradeErrorCode = (typeof TradeError)[keyof typeof TradeError];
