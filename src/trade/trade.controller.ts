import {
  Body,
  Controller,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Put,
} from '@nestjs/common';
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
import { TradeService, TradeServiceError } from './trade.service';

@Controller('trades')
export class TradeController {
  constructor(private readonly tradeService: TradeService) {}

  @Post()
  async createTrade(
    @Headers('x-player-id') playerId: string | undefined,
    @Body() body: CreateTradeRequest,
  ): Promise<CreateTradeResponse> {
    try {
      ensurePlayerId(playerId);
      return await this.tradeService.createTrade(playerId, body);
    } catch (error) {
      throw mapTradeError(error);
    }
  }

  @Put(':tradeId/offer')
  async updateOffer(
    @Headers('x-player-id') playerId: string | undefined,
    @Param('tradeId') tradeId: string,
    @Body() body: UpdateOfferRequest,
  ): Promise<UpdateOfferResponse> {
    try {
      ensurePlayerId(playerId);
      return await this.tradeService.updateOffer(playerId, tradeId, body);
    } catch (error) {
      throw mapTradeError(error);
    }
  }

  @Post(':tradeId/accept')
  async acceptTrade(
    @Headers('x-player-id') playerId: string | undefined,
    @Param('tradeId') tradeId: string,
    @Body() body: AcceptTradeRequest,
  ): Promise<AcceptTradeResponse> {
    try {
      ensurePlayerId(playerId);
      return await this.tradeService.acceptTrade(playerId, tradeId, body);
    } catch (error) {
      throw mapTradeError(error);
    }
  }

  @Post(':tradeId/cancel')
  async cancelTrade(
    @Headers('x-player-id') playerId: string | undefined,
    @Param('tradeId') tradeId: string,
  ): Promise<CancelTradeResponse> {
    try {
      ensurePlayerId(playerId);
      return await this.tradeService.cancelTrade(playerId, tradeId);
    } catch (error) {
      throw mapTradeError(error);
    }
  }

  @Post(':tradeId/finalize')
  async finalizeTrade(
    @Param('tradeId') tradeId: string,
    @Body() body: FinalizeTradeRequest,
  ): Promise<FinalizeTradeResponse> {
    try {
      return await this.tradeService.finalizeTrade(tradeId, body);
    } catch (error) {
      throw mapTradeError(error);
    }
  }
}

function ensurePlayerId(playerId: string | undefined): asserts playerId is string {
  if (!playerId || typeof playerId !== 'string') {
    throw new TradeServiceError(TradeError.NotParticipant);
  }
}

function mapTradeError(error: unknown): HttpException {
  if (error instanceof HttpException) {
    return error;
  }
  if (error instanceof TradeServiceError) {
    const status = mapStatus(error.code);
    return new HttpException({ error: error.code }, status);
  }
  return new HttpException({ error: 'INTERNAL_ERROR' }, HttpStatus.INTERNAL_SERVER_ERROR);
}

function mapStatus(code: string): HttpStatus {
  switch (code) {
    case TradeError.TradeNotFound:
      return HttpStatus.NOT_FOUND;
    case TradeError.NotParticipant:
      return HttpStatus.FORBIDDEN;
    case TradeError.AlreadyFinalized:
      return HttpStatus.CONFLICT;
    default:
      return HttpStatus.BAD_REQUEST;
  }
}
