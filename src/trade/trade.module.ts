import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { TradeController } from './trade.controller';
import { TradeService } from './trade.service';

@Module({
  controllers: [TradeController],
  providers: [TradeService, PrismaService],
})
export class TradeModule {}
