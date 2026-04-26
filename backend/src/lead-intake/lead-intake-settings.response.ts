import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LeadIntakeChannel } from './lead-intake-channel.enum';
import { LeadIntakeMode } from './lead-intake-mode.enum';
import { OrganizationLeadIntakeSetting } from './organization-lead-intake-setting.entity';

export class LeadIntakeChannelSettingResponse {
  @ApiProperty({ enum: LeadIntakeChannel })
  channel: LeadIntakeChannel;

  @ApiProperty()
  enabled: boolean;

  @ApiProperty({ enum: LeadIntakeMode })
  mode: LeadIntakeMode;

  @ApiPropertyOptional()
  externalAccountId: string | null;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  credentials: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  config: Record<string, unknown> | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  static fromEntity(
    entity: OrganizationLeadIntakeSetting,
  ): LeadIntakeChannelSettingResponse {
    return {
      channel: entity.channel,
      enabled: entity.enabled,
      mode: entity.mode,
      externalAccountId: entity.externalAccountId,
      credentials: entity.credentials,
      config: entity.config,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}

export class LeadIntakeSettingsResponse {
  @ApiProperty()
  organizationId: string;

  @ApiProperty({ type: [LeadIntakeChannelSettingResponse] })
  channels: LeadIntakeChannelSettingResponse[];
}
