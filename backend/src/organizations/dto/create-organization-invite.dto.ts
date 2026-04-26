import { ApiProperty } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';

export class CreateOrganizationInviteDto {
  @ApiProperty({ example: 'teammate@example.com' })
  @IsEmail()
  email: string;
}
