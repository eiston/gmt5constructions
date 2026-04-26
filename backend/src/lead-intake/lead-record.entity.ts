import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Organization } from '../organizations/organization.entity';
import { LeadIntakeChannel } from './lead-intake-channel.enum';
import { LeadRecordStatus } from './lead-record-status.enum';

@Entity({ name: 'lead_records' })
@Index(['organizationId', 'channel', 'createdAt'])
export class LeadRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id' })
  organizationId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: Organization;

  @Column({ type: 'enum', enum: LeadIntakeChannel })
  channel: LeadIntakeChannel;

  @Column({ name: 'external_lead_id' })
  externalLeadId: string;

  @Column({ name: 'full_name', type: 'text', nullable: true })
  fullName: string | null;

  @Column({ type: 'text', nullable: true })
  email: string | null;

  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ name: 'source_page', type: 'text', nullable: true })
  sourcePage: string | null;

  @Column({ name: 'campaign_name', type: 'text', nullable: true })
  campaignName: string | null;

  @Column({
    type: 'enum',
    enum: LeadRecordStatus,
    default: LeadRecordStatus.NEW,
  })
  status: LeadRecordStatus;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ name: 'inquired_at', type: 'timestamptz' })
  inquiredAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
