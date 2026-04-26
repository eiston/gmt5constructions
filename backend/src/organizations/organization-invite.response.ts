import { ApiProperty } from '@nestjs/swagger';
import { OrganizationInvite } from './organization-invite.entity';
import { OrganizationInviteStatus } from './organization-invite-status.enum';

export class OrganizationInviteResponse {
  @ApiProperty()
  id: string;

  @ApiProperty()
  organizationId: string;

  @ApiProperty()
  email: string;

  @ApiProperty({ enum: OrganizationInviteStatus })
  status: OrganizationInviteStatus;

  @ApiProperty()
  invitedByUserId: string;

  @ApiProperty({ nullable: true })
  acceptedByUserId: string | null;

  @ApiProperty({ nullable: true })
  acceptedAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  static fromEntity(invite: OrganizationInvite): OrganizationInviteResponse {
    return {
      id: invite.id,
      organizationId: invite.organizationId,
      email: invite.email,
      status: invite.status,
      invitedByUserId: invite.invitedByUserId,
      acceptedByUserId: invite.acceptedByUserId,
      acceptedAt: invite.acceptedAt,
      createdAt: invite.createdAt,
      updatedAt: invite.updatedAt,
    };
  }
}
