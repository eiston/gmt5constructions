import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OrganizationMembership } from '../organizations/organization-membership.entity';
import { OrganizationRole } from '../organizations/organization-role.enum';
import { LeadIntakeChannelSettingDto } from './dto/lead-intake-channel-setting.dto';
import { IngestLeadDto } from './dto/ingest-lead.dto';
import { LeadIntakeChannel } from './lead-intake-channel.enum';
import { LeadIntakeMode } from './lead-intake-mode.enum';
import { LeadRecord } from './lead-record.entity';
import { OrganizationLeadIntakeSetting } from './organization-lead-intake-setting.entity';

@Injectable()
export class LeadIntakeService {
  constructor(
    @InjectRepository(OrganizationLeadIntakeSetting)
    private readonly settingsRepository: Repository<OrganizationLeadIntakeSetting>,
    @InjectRepository(LeadRecord)
    private readonly leadRecordsRepository: Repository<LeadRecord>,
    @InjectRepository(OrganizationMembership)
    private readonly membershipsRepository: Repository<OrganizationMembership>,
  ) {}

  async getSettings(
    actorUserId: string,
    organizationId: string,
  ): Promise<OrganizationLeadIntakeSetting[]> {
    await this.requireMembership(actorUserId, organizationId);

    const existingSettings = await this.settingsRepository.find({
      where: { organizationId },
      order: { channel: 'ASC' },
    });

    return this.withDefaultSettings(organizationId, existingSettings);
  }

  async updateSettings(
    actorUserId: string,
    organizationId: string,
    channels: LeadIntakeChannelSettingDto[],
  ): Promise<OrganizationLeadIntakeSetting[]> {
    await this.requireOwner(actorUserId, organizationId);

    for (const channel of channels) {
      const existing = await this.settingsRepository.findOne({
        where: { organizationId, channel: channel.channel },
      });

      const entity = this.settingsRepository.create({
        id: existing?.id,
        organizationId,
        channel: channel.channel,
        enabled: channel.enabled,
        mode: channel.mode,
        externalAccountId: channel.externalAccountId?.trim() || null,
        credentials: channel.credentials ?? null,
        config: channel.config ?? null,
      });

      await this.settingsRepository.save(entity);
    }

    return this.getSettings(actorUserId, organizationId);
  }

  async listLeads(
    actorUserId: string,
    organizationId: string,
  ): Promise<LeadRecord[]> {
    await this.requireMembership(actorUserId, organizationId);

    return this.leadRecordsRepository.find({
      where: { organizationId },
      order: { inquiredAt: 'DESC', createdAt: 'DESC' },
    });
  }

  async syncChannel(
    actorUserId: string,
    organizationId: string,
    channel: LeadIntakeChannel,
    mockCount = 3,
  ): Promise<LeadRecord[]> {
    await this.requireMembership(actorUserId, organizationId);

    const settings = await this.getSettings(actorUserId, organizationId);
    const setting = settings.find((item) => item.channel === channel);

    if (!setting?.enabled) {
      throw new ForbiddenException(`Channel ${channel} is not enabled`);
    }

    const shouldUseMock =
      setting.mode === LeadIntakeMode.MOCK || !setting.credentials;

    if (!shouldUseMock) {
      return [];
    }

    const leads = Array.from({ length: mockCount }, (_, index) =>
      this.createMockLead(organizationId, channel, index),
    );

    return this.leadRecordsRepository.save(leads);
  }

  async ingestLead(
    actorUserId: string,
    organizationId: string,
    channel: LeadIntakeChannel,
    payload: IngestLeadDto,
  ): Promise<LeadRecord> {
    await this.requireMembership(actorUserId, organizationId);

    const lead = this.leadRecordsRepository.create({
      organizationId,
      channel,
      externalLeadId:
        payload.externalLeadId ?? `${channel}-${payload.inquiredAt.getTime()}`,
      fullName: payload.fullName ?? null,
      email: payload.email?.toLowerCase() ?? null,
      phone: payload.phone ?? null,
      message: payload.message ?? null,
      sourcePage: payload.sourcePage ?? null,
      campaignName: payload.campaignName ?? null,
      metadata: payload.metadata ?? null,
      inquiredAt: payload.inquiredAt,
    });

    return this.leadRecordsRepository.save(lead);
  }

  private async requireMembership(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationMembership> {
    const membership = await this.membershipsRepository.findOne({
      where: { organizationId, userId },
    });

    if (!membership) {
      throw new NotFoundException('Organization not found');
    }

    return membership;
  }

  private async requireOwner(
    userId: string,
    organizationId: string,
  ): Promise<OrganizationMembership> {
    const membership = await this.requireMembership(userId, organizationId);

    if (membership.role !== OrganizationRole.OWNER) {
      throw new ForbiddenException(
        'Only organization owners can manage lead intake settings',
      );
    }

    return membership;
  }

  private withDefaultSettings(
    organizationId: string,
    existingSettings: OrganizationLeadIntakeSetting[],
  ): OrganizationLeadIntakeSetting[] {
    return Object.values(LeadIntakeChannel).map((channel) => {
      const existing = existingSettings.find(
        (item) => item.channel === channel,
      );

      if (existing) {
        return existing;
      }

      return this.settingsRepository.create({
        organizationId,
        channel,
        enabled: false,
        mode: LeadIntakeMode.MOCK,
        externalAccountId: null,
        credentials: null,
        config: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      });
    });
  }

  private createMockLead(
    organizationId: string,
    channel: LeadIntakeChannel,
    index: number,
  ): LeadRecord {
    const timestamp = Date.now() - index * 60_000;
    const firstName = ['Avery', 'Jordan', 'Sam', 'Taylor'][index % 4];
    const intent = {
      [LeadIntakeChannel.GMAIL]: 'sent an email asking for a quote',
      [LeadIntakeChannel.WHATSAPP]: 'messaged on WhatsApp about project timing',
      [LeadIntakeChannel.META]: 'submitted a Meta lead form for remodeling',
      [LeadIntakeChannel.TIKTOK]: 'responded to a TikTok campaign about builds',
    }[channel];

    return this.leadRecordsRepository.create({
      organizationId,
      channel,
      externalLeadId: `${channel}-mock-${timestamp}-${index + 1}`,
      fullName: `${firstName} Prospect`,
      email:
        channel === LeadIntakeChannel.WHATSAPP
          ? null
          : `${channel}.${index + 1}@example.com`,
      phone: `+14155550${String(index + 100).slice(-3)}`,
      message: `${firstName} ${intent}.`,
      sourcePage: `${channel}-campaign-${index + 1}`,
      campaignName: `${channel.toUpperCase()} Spring Intake`,
      metadata: {
        provider: channel,
        mock: true,
        importBatch: new Date(timestamp).toISOString(),
      },
      inquiredAt: new Date(timestamp),
    });
  }
}
