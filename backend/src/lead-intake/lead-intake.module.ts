import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrganizationMembership } from '../organizations/organization-membership.entity';
import { LeadIntakeController } from './lead-intake.controller';
import { LeadRecord } from './lead-record.entity';
import { LeadIntakeService } from './lead-intake.service';
import { OrganizationLeadIntakeSetting } from './organization-lead-intake-setting.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      OrganizationLeadIntakeSetting,
      LeadRecord,
      OrganizationMembership,
    ]),
  ],
  controllers: [LeadIntakeController],
  providers: [LeadIntakeService],
})
export class LeadIntakeModule {}
