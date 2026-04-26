import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { LeadIntakeModule } from './lead-intake/lead-intake.module';
import { LeadRecord } from './lead-intake/lead-record.entity';
import { OrganizationLeadIntakeSetting } from './lead-intake/organization-lead-intake-setting.entity';
import { OrganizationInvite } from './organizations/organization-invite.entity';
import { OrganizationMembership } from './organizations/organization-membership.entity';
import { Organization } from './organizations/organization.entity';
import { OrganizationsModule } from './organizations/organizations.module';
import { User } from './users/user.entity';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [`.env.${process.env.NODE_ENV ?? 'development'}`, '.env'],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST', 'localhost'),
        port: configService.get<number>('DB_PORT', 5432),
        username: configService.get<string>('DB_USERNAME', 'postgres'),
        password: configService.get<string>('DB_PASSWORD', 'postgres'),
        database: configService.get<string>('DB_DATABASE', 'nest_auth'),
        entities: [
          User,
          Organization,
          OrganizationMembership,
          OrganizationInvite,
          OrganizationLeadIntakeSetting,
          LeadRecord,
        ],
        synchronize:
          configService.get<string>('TYPEORM_SYNC', 'true') === 'true',
      }),
    }),
    AuthModule,
    OrganizationsModule,
    LeadIntakeModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
