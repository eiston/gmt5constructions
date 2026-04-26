import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { User } from '../users/user.entity';
import { IngestLeadDto } from './dto/ingest-lead.dto';
import { UpdateLeadIntakeSettingsDto } from './dto/lead-intake-channel-setting.dto';
import { LeadIntakeSyncDto } from './dto/lead-intake-sync.dto';
import { LeadIntakeChannel } from './lead-intake-channel.enum';
import { LeadIntakeSettingsResponse } from './lead-intake-settings.response';
import { LeadIntakeService } from './lead-intake.service';
import { LeadRecordResponse } from './lead-record.response';

type AuthenticatedRequest = Request & { user: User };

@ApiTags('lead-intake')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('organizations/:organizationId/lead-intake')
export class LeadIntakeController {
  constructor(private readonly leadIntakeService: LeadIntakeService) {}

  @Get('settings')
  @ApiOkResponse({ type: LeadIntakeSettingsResponse })
  async getSettings(
    @Req() request: AuthenticatedRequest,
    @Param('organizationId') organizationId: string,
  ): Promise<LeadIntakeSettingsResponse> {
    const channels = await this.leadIntakeService.getSettings(
      request.user.id,
      organizationId,
    );

    return {
      organizationId,
      channels: channels.map((channel) => ({
        channel: channel.channel,
        enabled: channel.enabled,
        mode: channel.mode,
        externalAccountId: channel.externalAccountId,
        credentials: channel.credentials,
        config: channel.config,
        createdAt: channel.createdAt,
        updatedAt: channel.updatedAt,
      })),
    };
  }

  @Put('settings')
  @ApiOkResponse({ type: LeadIntakeSettingsResponse })
  async updateSettings(
    @Req() request: AuthenticatedRequest,
    @Param('organizationId') organizationId: string,
    @Body() updateLeadIntakeSettingsDto: UpdateLeadIntakeSettingsDto,
  ): Promise<LeadIntakeSettingsResponse> {
    const channels = await this.leadIntakeService.updateSettings(
      request.user.id,
      organizationId,
      updateLeadIntakeSettingsDto.channels,
    );

    return {
      organizationId,
      channels: channels.map((channel) => ({
        channel: channel.channel,
        enabled: channel.enabled,
        mode: channel.mode,
        externalAccountId: channel.externalAccountId,
        credentials: channel.credentials,
        config: channel.config,
        createdAt: channel.createdAt,
        updatedAt: channel.updatedAt,
      })),
    };
  }

  @Get('leads')
  @ApiOkResponse({ type: LeadRecordResponse, isArray: true })
  async listLeads(
    @Req() request: AuthenticatedRequest,
    @Param('organizationId') organizationId: string,
  ): Promise<LeadRecordResponse[]> {
    const leads = await this.leadIntakeService.listLeads(
      request.user.id,
      organizationId,
    );

    return leads.map((lead) => LeadRecordResponse.fromEntity(lead));
  }

  @Post('sync/:channel')
  @ApiCreatedResponse({ type: LeadRecordResponse, isArray: true })
  async syncChannel(
    @Req() request: AuthenticatedRequest,
    @Param('organizationId') organizationId: string,
    @Param('channel') channel: LeadIntakeChannel,
    @Body() syncDto: LeadIntakeSyncDto,
  ): Promise<LeadRecordResponse[]> {
    const leads = await this.leadIntakeService.syncChannel(
      request.user.id,
      organizationId,
      channel,
      syncDto.mockCount,
    );

    return leads.map((lead) => LeadRecordResponse.fromEntity(lead));
  }

  @Post('ingest/:channel')
  @ApiCreatedResponse({ type: LeadRecordResponse })
  async ingestLead(
    @Req() request: AuthenticatedRequest,
    @Param('organizationId') organizationId: string,
    @Param('channel') channel: LeadIntakeChannel,
    @Body() payload: IngestLeadDto,
  ): Promise<LeadRecordResponse> {
    const lead = await this.leadIntakeService.ingestLead(
      request.user.id,
      organizationId,
      channel,
      payload,
    );

    return LeadRecordResponse.fromEntity(lead);
  }
}
