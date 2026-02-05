import { Injectable } from '@nestjs/common';
import { Prisma, TradeStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import {
  AcceptTradeRequest,
  AcceptTradeResponse,
  CancelTradeResponse,
  CreateTradeRequest,
  CreateTradeResponse,
  FinalizeTradeRequest,
  FinalizeTradeResponse,
  UpdateOfferRequest,
  UpdateOfferResponse,
} from './dto';
import { TradeError } from './errors';

const ACTIVE_STATUSES: TradeStatus[] = ['PENDING', 'ACTIVE', 'ACCEPTED'];

@Injectable()
export class TradeService {
  constructor(private readonly prisma: PrismaService) {}

  async createTrade(playerId: string, dto: CreateTradeRequest): Promise<CreateTradeResponse> {
    const targetId = dto.targetPlayerId;
    if (!targetId || targetId === playerId) {
      throw new TradeServiceError(TradeError.PlayerNotFound);
    }

    const [player, target] = await Promise.all([
      this.prisma.player.findUnique({ where: { id: playerId } }),
      this.prisma.player.findUnique({ where: { id: targetId } }),
    ]);

    if (!player || !target) {
      throw new TradeServiceError(TradeError.PlayerNotFound);
    }

    if (player.zoneId !== target.zoneId) {
      throw new TradeServiceError(TradeError.InvalidZone);
    }

    const existing = await this.prisma.tradeSession.findFirst({
      where: {
        status: { in: ACTIVE_STATUSES },
        OR: [
          { playerAId: playerId, playerBId: targetId },
          { playerAId: targetId, playerBId: playerId },
        ],
      },
    });

    if (existing) {
      throw new TradeServiceError(TradeError.TradeAlreadyActive);
    }

    const trade = await this.prisma.tradeSession.create({
      data: {
        playerAId: playerId,
        playerBId: targetId,
        zoneId: player.zoneId,
        offers: {
          create: [{ playerId }, { playerId: targetId }],
        },
      },
    });

    return { tradeId: trade.id, status: trade.status };
  }

  async updateOffer(
    playerId: string,
    tradeId: string,
    dto: UpdateOfferRequest,
  ): Promise<UpdateOfferResponse> {
    const trade = await this.prisma.tradeSession.findUnique({
      where: { id: tradeId },
      include: { offers: { include: { items: true } } },
    });

    if (!trade) {
      throw new TradeServiceError(TradeError.TradeNotFound);
    }

    const offer = trade.offers.find((entry) => entry.playerId === playerId);
    const otherOffer = trade.offers.find((entry) => entry.playerId !== playerId);
    if (!offer || !otherOffer) {
      throw new TradeServiceError(TradeError.NotParticipant);
    }

    const items = dto.items ?? [];
    const gold = dto.gold ?? 0;
    if (!Number.isInteger(gold) || gold < 0) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }

    validateOfferItems(items);

    const player = await this.prisma.player.findUnique({ where: { id: playerId } });
    if (!player) {
      throw new TradeServiceError(TradeError.PlayerNotFound);
    }
    if (gold > player.gold) {
      throw new TradeServiceError(TradeError.InsufficientGold);
    }

    const itemRecords = await this.prisma.item.findMany({
      where: { id: { in: items.map((item) => item.itemId) } },
    });
    validateItemOwnershipAndTradability(items, itemRecords, playerId);

    const hasAnyOffer =
      gold > 0 || items.length > 0 || otherOffer.gold > 0 || otherOffer.items.length > 0;
    const nextStatus: TradeStatus = hasAnyOffer ? 'ACTIVE' : 'PENDING';

    const nextVersion = trade.offerVersion + 1;

    const mutations: Prisma.PrismaPromise<unknown>[] = [
      this.prisma.tradeOffer.update({
        where: { id: offer.id },
        data: {
          gold,
          acceptedAt: null,
        },
      }),
      this.prisma.tradeOffer.update({
        where: { id: otherOffer.id },
        data: { acceptedAt: null },
      }),
      this.prisma.tradeOfferItem.deleteMany({
        where: { offerId: offer.id },
      }),
      this.prisma.tradeSession.update({
        where: { id: tradeId },
        data: { status: nextStatus, offerVersion: nextVersion },
      }),
    ];

    if (items.length > 0) {
      mutations.push(
        this.prisma.tradeOfferItem.createMany({
          data: items.map((item) => ({
            offerId: offer.id,
            itemId: item.itemId,
            quantity: item.quantity,
          })),
        }),
      );
    }

    await this.prisma.$transaction(mutations);

    return { status: nextStatus, offerVersion: nextVersion };
  }

  async acceptTrade(
    playerId: string,
    tradeId: string,
    dto: AcceptTradeRequest,
  ): Promise<AcceptTradeResponse> {
    const trade = await this.prisma.tradeSession.findUnique({
      where: { id: tradeId },
      include: {
        offers: { include: { items: true } },
      },
    });

    if (!trade) {
      throw new TradeServiceError(TradeError.TradeNotFound);
    }

    const offer = trade.offers.find((entry) => entry.playerId === playerId);
    if (!offer) {
      throw new TradeServiceError(TradeError.NotParticipant);
    }

    if (!Number.isInteger(dto.offerVersion) || dto.offerVersion < 0) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }

    if (trade.offerVersion !== dto.offerVersion) {
      throw new TradeServiceError(TradeError.StaleOffer);
    }

    if (
      trade.status === 'CANCELLED' ||
      trade.status === 'COMPLETED' ||
      trade.status === 'EXPIRED'
    ) {
      throw new TradeServiceError(TradeError.NotAccepted);
    }

    await this.validateOffers(trade);

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.tradeOffer.update({
        where: { id: offer.id },
        data: { acceptedAt: now },
      });

      const offers = await tx.tradeOffer.findMany({
        where: { tradeId },
        select: { acceptedAt: true },
      });

      const isAccepted = offers.every((entry) => entry.acceptedAt !== null);
      const status: TradeStatus = isAccepted ? 'ACCEPTED' : 'ACTIVE';

      await tx.tradeSession.update({
        where: { id: tradeId },
        data: { status },
      });

      return status;
    });

    return { status: updated };
  }

  async cancelTrade(playerId: string, tradeId: string): Promise<CancelTradeResponse> {
    const trade = await this.prisma.tradeSession.findUnique({
      where: { id: tradeId },
      include: { offers: true },
    });

    if (!trade) {
      throw new TradeServiceError(TradeError.TradeNotFound);
    }

    const isParticipant = trade.offers.some((entry) => entry.playerId === playerId);
    if (!isParticipant) {
      throw new TradeServiceError(TradeError.NotParticipant);
    }

    if (trade.status === 'COMPLETED') {
      throw new TradeServiceError(TradeError.AlreadyFinalized);
    }

    await this.prisma.tradeSession.update({
      where: { id: tradeId },
      data: { status: 'CANCELLED' },
    });

    return { status: 'CANCELLED' };
  }

  async finalizeTrade(tradeId: string, dto: FinalizeTradeRequest): Promise<FinalizeTradeResponse> {
    const idempotencyKey = dto.idempotencyKey;
    if (!idempotencyKey) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }

    return this.prisma.$transaction(
      async (tx) => {
        const trade = await tx.tradeSession.findUnique({
          where: { id: tradeId },
          include: {
            offers: { include: { items: true } },
          },
        });

        if (!trade) {
          throw new TradeServiceError(TradeError.TradeNotFound);
        }

        if (trade.status === 'COMPLETED') {
          const existing = await tx.tradeFinalizeKey.findUnique({
            where: {
              tradeId_idempotencyKey: { tradeId, idempotencyKey },
            },
          });
          if (existing) {
            return { status: 'COMPLETED' } as FinalizeTradeResponse;
          }
          throw new TradeServiceError(TradeError.AlreadyFinalized);
        }

        if (trade.status !== 'ACCEPTED') {
          throw new TradeServiceError(TradeError.NotAccepted);
        }

        await this.ensureIdempotencyKey(tx, tradeId, idempotencyKey);

        await this.validateOffers(trade, tx);

        const playerIds = [trade.playerAId, trade.playerBId];
        const players = await tx.player.findMany({ where: { id: { in: playerIds } } });
        if (players.length !== 2) {
          throw new TradeServiceError(TradeError.ValidationFailed);
        }

        const beforeItems = await tx.item.findMany({ where: { ownerId: { in: playerIds } } });
        const beforeSnapshot = snapshotInventory(players, beforeItems);

        await this.transferAssets(tx, trade);

        await tx.tradeSession.update({
          where: { id: tradeId },
          data: { status: 'COMPLETED' },
        });

        const afterPlayers = await tx.player.findMany({ where: { id: { in: playerIds } } });
        const afterItems = await tx.item.findMany({ where: { ownerId: { in: playerIds } } });
        const afterSnapshot = snapshotInventory(afterPlayers, afterItems);

        await tx.tradeAudit.create({
          data: {
            tradeId,
            beforeSnapshot,
            afterSnapshot,
          },
        });

        return { status: 'COMPLETED' } as FinalizeTradeResponse;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private async ensureIdempotencyKey(
    tx: Prisma.TransactionClient,
    tradeId: string,
    idempotencyKey: string,
  ): Promise<void> {
    try {
      await tx.tradeFinalizeKey.create({
        data: { tradeId, idempotencyKey },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return;
      }
      throw error;
    }
  }

  private async validateOffers(
    trade: {
      offers: Array<{
        playerId: string;
        gold: number;
        items: Array<{ itemId: string; quantity: number }>;
      }>;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    const playerIds = trade.offers.map((offer) => offer.playerId);
    const players = await client.player.findMany({ where: { id: { in: playerIds } } });
    if (players.length !== playerIds.length) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }
    const goldMap = new Map(players.map((player) => [player.id, player.gold]));

    const itemIds = trade.offers.flatMap((offer) => offer.items.map((item) => item.itemId));
    const items = itemIds.length
      ? await client.item.findMany({ where: { id: { in: itemIds } } })
      : [];

    for (const offer of trade.offers) {
      const gold = goldMap.get(offer.playerId) ?? 0;
      if (offer.gold > gold) {
        throw new TradeServiceError(TradeError.ValidationFailed);
      }
      validateItemOwnershipAndTradability(offer.items, items, offer.playerId, true);
    }
  }

  private async transferAssets(
    tx: Prisma.TransactionClient,
    trade: {
      offers: Array<{
        playerId: string;
        gold: number;
        items: Array<{ itemId: string; quantity: number }>;
      }>;
      playerAId: string;
      playerBId: string;
    },
  ): Promise<void> {
    const itemIds = trade.offers.flatMap((offer) => offer.items.map((item) => item.itemId));
    const items = await tx.item.findMany({ where: { id: { in: itemIds } } });
    const itemMap = new Map(items.map((item) => [item.id, item]));

    const offerA = trade.offers.find((offer) => offer.playerId === trade.playerAId);
    const offerB = trade.offers.find((offer) => offer.playerId === trade.playerBId);
    if (!offerA || !offerB) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }

    const deltaA = offerB.gold - offerA.gold;
    const deltaB = offerA.gold - offerB.gold;

    await Promise.all([
      tx.player.update({
        where: { id: trade.playerAId },
        data: { gold: deltaA >= 0 ? { increment: deltaA } : { decrement: Math.abs(deltaA) } },
      }),
      tx.player.update({
        where: { id: trade.playerBId },
        data: { gold: deltaB >= 0 ? { increment: deltaB } : { decrement: Math.abs(deltaB) } },
      }),
    ]);

    for (const offer of trade.offers) {
      const targetPlayerId = offer.playerId === trade.playerAId ? trade.playerBId : trade.playerAId;
      for (const offerItem of offer.items) {
        const item = itemMap.get(offerItem.itemId);
        if (!item) {
          throw new TradeServiceError(TradeError.ValidationFailed);
        }
        if (offerItem.quantity === item.stackSize) {
          await tx.item.update({
            where: { id: item.id },
            data: { ownerId: targetPlayerId },
          });
        } else if (offerItem.quantity < item.stackSize) {
          await tx.item.update({
            where: { id: item.id },
            data: { stackSize: item.stackSize - offerItem.quantity },
          });
          await tx.item.create({
            data: {
              ownerId: targetPlayerId,
              templateId: item.templateId,
              stackSize: offerItem.quantity,
              tradable: item.tradable,
            },
          });
        } else {
          throw new TradeServiceError(TradeError.ValidationFailed);
        }
      }
    }
  }
}

export class TradeServiceError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

function validateOfferItems(items: Array<{ itemId: string; quantity: number }>): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (!item.itemId || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }
    if (seen.has(item.itemId)) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }
    seen.add(item.itemId);
  }
}

function validateItemOwnershipAndTradability(
  offerItems: Array<{ itemId: string; quantity: number }>,
  items: Array<{ id: string; ownerId: string; tradable: boolean; stackSize: number }>,
  ownerId: string,
  allowValidationFailed = false,
): void {
  const itemMap = new Map(items.map((item) => [item.id, item]));
  for (const offerItem of offerItems) {
    if (!Number.isInteger(offerItem.quantity) || offerItem.quantity <= 0) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }
    const item = itemMap.get(offerItem.itemId);
    if (!item || item.ownerId !== ownerId) {
      throw new TradeServiceError(
        allowValidationFailed ? TradeError.ValidationFailed : TradeError.ItemNotOwned,
      );
    }
    if (!item.tradable) {
      throw new TradeServiceError(
        allowValidationFailed ? TradeError.ValidationFailed : TradeError.ItemNotTradable,
      );
    }
    if (offerItem.quantity > item.stackSize) {
      throw new TradeServiceError(TradeError.ValidationFailed);
    }
  }
}

function snapshotInventory(
  players: Array<{ id: string; gold: number }>,
  items: Array<{ id: string; ownerId: string; templateId: string; stackSize: number }>,
): Prisma.InputJsonValue {
  return {
    players: players.map((player) => ({ id: player.id, gold: player.gold })),
    items: items.map((item) => ({
      id: item.id,
      ownerId: item.ownerId,
      templateId: item.templateId,
      stackSize: item.stackSize,
    })),
  } as Prisma.InputJsonValue;
}
