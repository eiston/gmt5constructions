import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class LeadIntakeSyncDto {
  @ApiPropertyOptional({
    description: 'How many mock leads to generate when using mock mode',
    default: 3,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  mockCount?: number;
}
