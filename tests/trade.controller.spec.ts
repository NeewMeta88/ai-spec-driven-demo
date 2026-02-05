import { HttpException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TradeController } from '../src/trade/trade.controller';
import { TradeService } from '../src/trade/trade.service';

describe('TradeController', () => {
  let controller: TradeController;
  let service: TradeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TradeController],
      providers: [
        {
          provide: TradeService,
          useValue: {
            createTrade: jest.fn(),
            updateOffer: jest.fn(),
            acceptTrade: jest.fn(),
            cancelTrade: jest.fn(),
            finalizeTrade: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = moduleRef.get(TradeController);
    service = moduleRef.get(TradeService);
  });

  it('throws when player header missing', async () => {
    await expect(
      controller.createTrade(undefined as never, { targetPlayerId: 'p2' }),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('delegates createTrade', async () => {
    jest.spyOn(service, 'createTrade').mockResolvedValue({ tradeId: 't1', status: 'PENDING' });

    await expect(controller.createTrade('p1', { targetPlayerId: 'p2' })).resolves.toEqual({
      tradeId: 't1',
      status: 'PENDING',
    });
  });
});
