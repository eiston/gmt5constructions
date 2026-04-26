import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LeadIntakeChannel } from './lead-intake-channel.enum';
import { LeadRecordStatus } from './lead-record-status.enum';
import { LeadRecord } from './lead-record.entity';

export class LeadRecordResponse {
  @ApiProperty()
  id: string;

  @ApiProperty()
  organizationId: string;

  @ApiProperty({ enum: LeadIntakeChannel })
  channel: LeadIntakeChannel;

  @ApiProperty()
  externalLeadId: string;

  @ApiPropertyOptional()
  fullName: string | null;

  @ApiPropertyOptional()
  email: string | null;

  @ApiPropertyOptional()
  phone: string | null;

  @ApiPropertyOptional()
  message: string | null;

  @ApiPropertyOptional()
  sourcePage: string | null;

  @ApiPropertyOptional()
  campaignName: string | null;

  @ApiProperty({ enum: LeadRecordStatus })
  status: LeadRecordStatus;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  metadata: Record<string, unknown> | null;

  @ApiProperty()
  inquiredAt: Date;

  @ApiProperty()
  createdAt: Date;

  static fromEntity(entity: LeadRecord): LeadRecordResponse {
    return {
      id: entity.id,
      organizationId: entity.organizationId,
      channel: entity.channel,
      externalLeadId: entity.externalLeadId,
      fullName: entity.fullName,
      email: entity.email,
      phone: entity.phone,
      message: entity.message,
      sourcePage: entity.sourcePage,
      campaignName: entity.campaignName,
      status: entity.status,
      metadata: entity.metadata,
      inquiredAt: entity.inquiredAt,
      createdAt: entity.createdAt,
    };
  }
}
