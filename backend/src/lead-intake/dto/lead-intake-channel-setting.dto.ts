import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { LeadIntakeChannel } from '../lead-intake-channel.enum';
import { LeadIntakeMode } from '../lead-intake-mode.enum';

export class LeadIntakeChannelSettingDto {
  @ApiProperty({ enum: LeadIntakeChannel })
  @IsEnum(LeadIntakeChannel)
  channel: LeadIntakeChannel;

  @ApiProperty()
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({ enum: LeadIntakeMode })
  @IsEnum(LeadIntakeMode)
  mode: LeadIntakeMode;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  externalAccountId?: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  credentials?: Record<string, unknown>;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

export class UpdateLeadIntakeSettingsDto {
  @ApiProperty({ type: [LeadIntakeChannelSettingDto] })
  @ValidateNested({ each: true })
  @Type(() => LeadIntakeChannelSettingDto)
  channels: LeadIntakeChannelSettingDto[];
}
