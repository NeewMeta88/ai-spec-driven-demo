export type CreateTradeRequest = {
  targetPlayerId: string;
};

export type CreateTradeResponse = {
  tradeId: string;
  status: string;
};

export type OfferItemInput = {
  itemId: string;
  quantity: number;
};

export type UpdateOfferRequest = {
  items: OfferItemInput[];
  gold: number;
};

export type UpdateOfferResponse = {
  status: string;
  offerVersion: number;
};

export type AcceptTradeRequest = {
  offerVersion: number;
};

export type AcceptTradeResponse = {
  status: string;
};

export type CancelTradeResponse = {
  status: 'CANCELLED';
};

export type FinalizeTradeRequest = {
  idempotencyKey: string;
};

export type FinalizeTradeResponse = {
  status: 'COMPLETED';
};
