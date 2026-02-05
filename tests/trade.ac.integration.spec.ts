import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma.service';

const headersFor = (playerId: string) => ({ 'x-player-id': playerId });

describe('Trade AC Integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    prisma = moduleRef.get(PrismaService);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await prisma.$transaction([
      prisma.tradeFinalizeKey.deleteMany(),
      prisma.tradeAudit.deleteMany(),
      prisma.tradeOfferItem.deleteMany(),
      prisma.tradeOffer.deleteMany(),
      prisma.tradeSession.deleteMany(),
      prisma.item.deleteMany(),
      prisma.player.deleteMany(),
    ]);
  });

  it('AC1 - completes only when both accept same offerVersion', async () => {
    const playerA = await prisma.player.create({
      data: { name: 'Alice', zoneId: 'zone-1', gold: 100 },
    });
    const playerB = await prisma.player.create({
      data: { name: 'Bob', zoneId: 'zone-1', gold: 50 },
    });
    const itemA = await prisma.item.create({
      data: {
        ownerId: playerA.id,
        templateId: 'sword',
        stackSize: 1,
        tradable: true,
      },
    });
    const itemB = await prisma.item.create({
      data: {
        ownerId: playerB.id,
        templateId: 'shield',
        stackSize: 1,
        tradable: true,
      },
    });

    const createRes = await request(app.getHttpServer())
      .post('/trades')
      .set(headersFor(playerA.id))
      .send({ targetPlayerId: playerB.id })
      .expect(201);

    const tradeId = createRes.body.tradeId as string;

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerA.id))
      .send({ items: [{ itemId: itemA.id, quantity: 1 }], gold: 10 })
      .expect(200);

    const offerB = await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerB.id))
      .send({ items: [{ itemId: itemB.id, quantity: 1 }], gold: 0 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerA.id))
      .send({ offerVersion: offerB.body.offerVersion })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/finalize`)
      .send({ idempotencyKey: 'ac1-finalize-1' })
      .expect(400, { error: 'NOT_ACCEPTED' });

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerB.id))
      .send({ offerVersion: offerB.body.offerVersion })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/finalize`)
      .send({ idempotencyKey: 'ac1-finalize-2' })
      .expect(201, { status: 'COMPLETED' });

    const trade = await prisma.tradeSession.findUnique({ where: { id: tradeId } });
    expect(trade?.status).toBe('COMPLETED');
  });

  it('AC2 - offer change resets acceptance for both players', async () => {
    const playerA = await prisma.player.create({
      data: { name: 'Alice', zoneId: 'zone-1', gold: 100 },
    });
    const playerB = await prisma.player.create({
      data: { name: 'Bob', zoneId: 'zone-1', gold: 50 },
    });
    const itemA = await prisma.item.create({
      data: {
        ownerId: playerA.id,
        templateId: 'sword',
        stackSize: 1,
        tradable: true,
      },
    });

    const createRes = await request(app.getHttpServer())
      .post('/trades')
      .set(headersFor(playerA.id))
      .send({ targetPlayerId: playerB.id })
      .expect(201);

    const tradeId = createRes.body.tradeId as string;

    const offerA = await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerA.id))
      .send({ items: [{ itemId: itemA.id, quantity: 1 }], gold: 0 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerA.id))
      .send({ offerVersion: offerA.body.offerVersion })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerB.id))
      .send({ offerVersion: offerA.body.offerVersion })
      .expect(201);

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerA.id))
      .send({ items: [{ itemId: itemA.id, quantity: 1 }], gold: 5 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/finalize`)
      .send({ idempotencyKey: 'ac2-finalize' })
      .expect(400, { error: 'NOT_ACCEPTED' });

    const offers = await prisma.tradeOffer.findMany({
      where: { tradeId },
      select: { acceptedAt: true },
    });

    expect(offers.every((offer) => offer.acceptedAt === null)).toBe(true);
  });

  it('AC3 - transfers items and gold atomically', async () => {
    const playerA = await prisma.player.create({
      data: { name: 'Alice', zoneId: 'zone-1', gold: 100 },
    });
    const playerB = await prisma.player.create({
      data: { name: 'Bob', zoneId: 'zone-1', gold: 20 },
    });
    const stackItem = await prisma.item.create({
      data: {
        ownerId: playerA.id,
        templateId: 'potion',
        stackSize: 5,
        tradable: true,
      },
    });

    const createRes = await request(app.getHttpServer())
      .post('/trades')
      .set(headersFor(playerA.id))
      .send({ targetPlayerId: playerB.id })
      .expect(201);

    const tradeId = createRes.body.tradeId as string;

    const offerA = await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerA.id))
      .send({ items: [{ itemId: stackItem.id, quantity: 2 }], gold: 30 })
      .expect(200);

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerB.id))
      .send({ items: [], gold: 10 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerA.id))
      .send({ offerVersion: offerA.body.offerVersion + 1 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerB.id))
      .send({ offerVersion: offerA.body.offerVersion + 1 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/finalize`)
      .send({ idempotencyKey: 'ac3-finalize' })
      .expect(201);

    const [playerAFresh, playerBFresh] = await prisma.player.findMany({
      where: { id: { in: [playerA.id, playerB.id] } },
    });

    expect(playerAFresh.gold).toBe(80);
    expect(playerBFresh.gold).toBe(40);

    const itemsA = await prisma.item.findMany({ where: { ownerId: playerA.id } });
    const itemsB = await prisma.item.findMany({ where: { ownerId: playerB.id } });

    const remainingStack = itemsA.find((item) => item.templateId === 'potion');
    const transferredStack = itemsB.find((item) => item.templateId === 'potion');

    expect(remainingStack?.stackSize).toBe(3);
    expect(transferredStack?.stackSize).toBe(2);
  });

  it('AC4 - finalize fails if items/gold missing at commit time', async () => {
    const playerA = await prisma.player.create({
      data: { name: 'Alice', zoneId: 'zone-1', gold: 100 },
    });
    const playerB = await prisma.player.create({
      data: { name: 'Bob', zoneId: 'zone-1', gold: 10 },
    });
    const itemA = await prisma.item.create({
      data: {
        ownerId: playerA.id,
        templateId: 'gem',
        stackSize: 1,
        tradable: true,
      },
    });

    const createRes = await request(app.getHttpServer())
      .post('/trades')
      .set(headersFor(playerA.id))
      .send({ targetPlayerId: playerB.id })
      .expect(201);

    const tradeId = createRes.body.tradeId as string;

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerA.id))
      .send({ items: [{ itemId: itemA.id, quantity: 1 }], gold: 0 })
      .expect(200);

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerB.id))
      .send({ items: [], gold: 10 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerA.id))
      .send({ offerVersion: 2 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerB.id))
      .send({ offerVersion: 2 })
      .expect(201);

    await prisma.player.update({ where: { id: playerB.id }, data: { gold: 0 } });

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/finalize`)
      .send({ idempotencyKey: 'ac4-finalize' })
      .expect(400, { error: 'VALIDATION_FAILED' });

    const trade = await prisma.tradeSession.findUnique({ where: { id: tradeId } });
    expect(trade?.status).toBe('ACCEPTED');

    const itemOwner = await prisma.item.findUnique({ where: { id: itemA.id } });
    expect(itemOwner?.ownerId).toBe(playerA.id);
  });

  it('AC5 - audit record exists for every completed trade', async () => {
    const playerA = await prisma.player.create({
      data: { name: 'Alice', zoneId: 'zone-1', gold: 50 },
    });
    const playerB = await prisma.player.create({
      data: { name: 'Bob', zoneId: 'zone-1', gold: 50 },
    });
    const itemA = await prisma.item.create({
      data: {
        ownerId: playerA.id,
        templateId: 'ring',
        stackSize: 1,
        tradable: true,
      },
    });

    const createRes = await request(app.getHttpServer())
      .post('/trades')
      .set(headersFor(playerA.id))
      .send({ targetPlayerId: playerB.id })
      .expect(201);

    const tradeId = createRes.body.tradeId as string;

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerA.id))
      .send({ items: [{ itemId: itemA.id, quantity: 1 }], gold: 0 })
      .expect(200);

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerB.id))
      .send({ items: [], gold: 0 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerA.id))
      .send({ offerVersion: 2 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/accept`)
      .set(headersFor(playerB.id))
      .send({ offerVersion: 2 })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/finalize`)
      .send({ idempotencyKey: 'ac5-finalize' })
      .expect(201);

    const audits = await prisma.tradeAudit.findMany({ where: { tradeId } });
    expect(audits).toHaveLength(1);
    expect(audits[0].beforeSnapshot).toBeTruthy();
    expect(audits[0].afterSnapshot).toBeTruthy();
  });

  it('AC6 - cancelled trades do not modify inventories', async () => {
    const playerA = await prisma.player.create({
      data: { name: 'Alice', zoneId: 'zone-1', gold: 75 },
    });
    const playerB = await prisma.player.create({
      data: { name: 'Bob', zoneId: 'zone-1', gold: 25 },
    });
    const itemA = await prisma.item.create({
      data: {
        ownerId: playerA.id,
        templateId: 'scroll',
        stackSize: 1,
        tradable: true,
      },
    });

    const createRes = await request(app.getHttpServer())
      .post('/trades')
      .set(headersFor(playerA.id))
      .send({ targetPlayerId: playerB.id })
      .expect(201);

    const tradeId = createRes.body.tradeId as string;

    await request(app.getHttpServer())
      .put(`/trades/${tradeId}/offer`)
      .set(headersFor(playerA.id))
      .send({ items: [{ itemId: itemA.id, quantity: 1 }], gold: 5 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/trades/${tradeId}/cancel`)
      .set(headersFor(playerA.id))
      .expect(201, { status: 'CANCELLED' });

    const playerAFresh = await prisma.player.findUnique({ where: { id: playerA.id } });
    const playerBFresh = await prisma.player.findUnique({ where: { id: playerB.id } });
    const itemAFresh = await prisma.item.findUnique({ where: { id: itemA.id } });

    expect(playerAFresh?.gold).toBe(75);
    expect(playerBFresh?.gold).toBe(25);
    expect(itemAFresh?.ownerId).toBe(playerA.id);
  });
});
