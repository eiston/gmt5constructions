import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '../organizations/organization.entity';
import { LeadIntakeChannel } from './lead-intake-channel.enum';
import { LeadIntakeMode } from './lead-intake-mode.enum';

@Entity({ name: 'organization_lead_intake_settings' })
@Unique(['organizationId', 'channel'])
export class OrganizationLeadIntakeSetting {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id' })
  organizationId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: Organization;

  @Column({ type: 'enum', enum: LeadIntakeChannel })
  channel: LeadIntakeChannel;

  @Column({ default: false })
  enabled: boolean;

  @Column({
    type: 'enum',
    enum: LeadIntakeMode,
    default: LeadIntakeMode.MOCK,
  })
  mode: LeadIntakeMode;

  @Column({ name: 'external_account_id', type: 'text', nullable: true })
  externalAccountId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  credentials: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  config: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
