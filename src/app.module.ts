import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { TradeModule } from './trade/trade.module';

@Module({
  imports: [TradeModule],
  controllers: [HealthController],
})
export class AppModule {}
