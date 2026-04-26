import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { OrganizationInvite } from './organization-invite.entity';
import { OrganizationInviteStatus } from './organization-invite-status.enum';
import { OrganizationMembership } from './organization-membership.entity';
import { Organization } from './organization.entity';
import { OrganizationRole } from './organization-role.enum';

@Injectable()
export class OrganizationsService {
  constructor(
    @InjectRepository(Organization)
    private readonly organizationsRepository: Repository<Organization>,
    @InjectRepository(OrganizationMembership)
    private readonly membershipsRepository: Repository<OrganizationMembership>,
    @InjectRepository(OrganizationInvite)
    private readonly invitesRepository: Repository<OrganizationInvite>,
  ) {}

  async createOrganization(
    owner: User,
    name: string,
  ): Promise<OrganizationMembership> {
    const organization = await this.organizationsRepository.save(
      this.organizationsRepository.create({ name: name.trim() }),
    );

    const membership = await this.membershipsRepository.save(
      this.membershipsRepository.create({
        organizationId: organization.id,
        userId: owner.id,
        role: OrganizationRole.OWNER,
      }),
    );

    return this.membershipsRepository.findOneOrFail({
      where: { id: membership.id },
      relations: { organization: true },
    });
  }

  listOrganizationsForUser(userId: string): Promise<OrganizationMembership[]> {
    return this.membershipsRepository.find({
      where: { userId },
      relations: { organization: true },
      order: {
        organization: {
          createdAt: 'ASC',
        },
      },
    });
  }

  async inviteUser(
    actor: User,
    organizationId: string,
    email: string,
  ): Promise<OrganizationInvite> {
    await this.requireOwner(actor.id, organizationId);

    const normalizedEmail = email.toLowerCase();
    const existingMembership = await this.membershipsRepository.findOne({
      where: { organizationId, user: { email: normalizedEmail } },
      relations: { user: true },
    });

    if (existingMembership) {
      throw new ConflictException(
        'User is already a member of this organization',
      );
    }

    const pendingInvite = await this.invitesRepository.findOne({
      where: {
        organizationId,
        email: normalizedEmail,
        status: OrganizationInviteStatus.PENDING,
      },
    });

    if (pendingInvite) {
      throw new ConflictException(
        'A pending invite already exists for this email',
      );
    }

    return this.invitesRepository.save(
      this.invitesRepository.create({
        organizationId,
        invitedByUserId: actor.id,
        email: normalizedEmail,
      }),
    );
  }

  async acceptInvite(
    user: User,
    inviteId: string,
  ): Promise<OrganizationMembership> {
    const invite = await this.invitesRepository.findOne({
      where: { id: inviteId },
      relations: { organization: true },
    });

    if (!invite) {
      throw new NotFoundException('Organization invite not found');
    }

    if (invite.status !== OrganizationInviteStatus.PENDING) {
      throw new ConflictException(
        'Organization invite has already been accepted',
      );
    }

    if (invite.email !== user.email.toLowerCase()) {
      throw new ForbiddenException(
        'This invite does not belong to the current user',
      );
    }

    const existingMembership = await this.membershipsRepository.findOne({
      where: { organizationId: invite.organizationId, userId: user.id },
    });

    if (existingMembership) {
      throw new ConflictException(
        'User is already a member of this organization',
      );
    }

    const membership = await this.membershipsRepository.save(
      this.membershipsRepository.create({
        organizationId: invite.organizationId,
        userId: user.id,
        role: OrganizationRole.MEMBER,
      }),
    );

    invite.status = OrganizationInviteStatus.ACCEPTED;
    invite.acceptedByUserId = user.id;
    invite.acceptedAt = new Date();
    await this.invitesRepository.save(invite);

    return this.membershipsRepository.findOneOrFail({
      where: { id: membership.id },
      relations: { organization: true },
    });
  }

  private async requireOwner(
    userId: string,
    organizationId: string,
  ): Promise<void> {
    const membership = await this.membershipsRepository.findOne({
      where: { organizationId, userId },
    });

    if (!membership) {
      throw new NotFoundException('Organization not found');
    }

    if (membership.role !== OrganizationRole.OWNER) {
      throw new ForbiddenException('Only organization owners can invite users');
    }
  }
}
