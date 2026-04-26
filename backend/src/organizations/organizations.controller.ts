import {
  Body,
  Controller,
  Get,
  Param,
  Post,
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
import { CreateOrganizationInviteDto } from './dto/create-organization-invite.dto';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { OrganizationInviteResponse } from './organization-invite.response';
import { OrganizationResponse } from './organization.response';
import { OrganizationsService } from './organizations.service';

type AuthenticatedRequest = Request & { user: User };

@ApiTags('organizations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get()
  @ApiOkResponse({ type: OrganizationResponse, isArray: true })
  async listMyOrganizations(
    @Req() request: AuthenticatedRequest,
  ): Promise<OrganizationResponse[]> {
    const memberships =
      await this.organizationsService.listOrganizationsForUser(request.user.id);

    return memberships.map((membership) =>
      OrganizationResponse.fromEntity(membership.organization, membership.role),
    );
  }

  @Post()
  @ApiCreatedResponse({ type: OrganizationResponse })
  async createOrganization(
    @Req() request: AuthenticatedRequest,
    @Body() createOrganizationDto: CreateOrganizationDto,
  ): Promise<OrganizationResponse> {
    const membership = await this.organizationsService.createOrganization(
      request.user,
      createOrganizationDto.name,
    );

    return OrganizationResponse.fromEntity(
      membership.organization,
      membership.role,
    );
  }

  @Post(':organizationId/invites')
  @ApiCreatedResponse({ type: OrganizationInviteResponse })
  async createInvite(
    @Req() request: AuthenticatedRequest,
    @Param('organizationId') organizationId: string,
    @Body() createOrganizationInviteDto: CreateOrganizationInviteDto,
  ): Promise<OrganizationInviteResponse> {
    const invite = await this.organizationsService.inviteUser(
      request.user,
      organizationId,
      createOrganizationInviteDto.email,
    );

    return OrganizationInviteResponse.fromEntity(invite);
  }

  @Post('invites/:inviteId/accept')
  @ApiOkResponse({ type: OrganizationResponse })
  async acceptInvite(
    @Req() request: AuthenticatedRequest,
    @Param('inviteId') inviteId: string,
  ): Promise<OrganizationResponse> {
    const membership = await this.organizationsService.acceptInvite(
      request.user,
      inviteId,
    );

    return OrganizationResponse.fromEntity(
      membership.organization,
      membership.role,
    );
  }
}
