import { ApiProperty } from '@nestjs/swagger';
import { Organization } from './organization.entity';
import { OrganizationRole } from './organization-role.enum';

export class OrganizationResponse {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ enum: OrganizationRole })
  role: OrganizationRole;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  static fromEntity(
    organization: Organization,
    role: OrganizationRole,
  ): OrganizationResponse {
    return {
      id: organization.id,
      name: organization.name,
      role,
      createdAt: organization.createdAt,
      updatedAt: organization.updatedAt,
    };
  }
}
