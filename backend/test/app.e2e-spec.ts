import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { setupApp } from './../src/app.setup';
import { DataSource } from 'typeorm';

type AuthBody = {
  accessToken: string;
  user: {
    id?: string;
    email: string;
    name: string | null;
    passwordHash?: string;
  };
};

type OrganizationBody = {
  id: string;
  name: string;
  role: string;
};

type InviteBody = {
  id: string;
  organizationId: string;
  email: string;
  status: string;
};

type LeadIntakeSettingsBody = {
  organizationId: string;
  channels: Array<{
    channel: string;
    enabled: boolean;
    mode: string;
    externalAccountId: string | null;
  }>;
};

type LeadBody = {
  id: string;
  organizationId: string;
  channel: string;
  externalLeadId: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  message: string | null;
};

describe('AppController (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let dataSource: DataSource;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE "users" RESTART IDENTITY CASCADE');
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('registers a user, logs in, and reads the authenticated profile', async () => {
    const email = 'demo@example.com';
    const password = 'password123';

    const registerResponse = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password, name: 'Demo User' })
      .expect(201);
    const registerBody = registerResponse.body as AuthBody;

    expect(registerBody).toMatchObject({
      user: { email, name: 'Demo User' },
    });
    expect(registerBody.accessToken).toEqual(expect.any(String));
    expect(registerBody.user.passwordHash).toBeUndefined();

    const loginResponse = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(201);
    const loginBody = loginResponse.body as AuthBody;

    expect(loginBody.accessToken).toEqual(expect.any(String));

    const profileResponse = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${loginBody.accessToken}`)
      .expect(200);

    expect(profileResponse.body).toMatchObject({
      email,
      name: 'Demo User',
    });
  });

  it('rejects invalid registration input', () => {
    return request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'not-an-email', password: 'short', extra: true })
      .expect(400);
  });

  it('requires a valid bearer token for the profile route', () => {
    return request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('lets a user create multiple organizations and invite another user', async () => {
    const ownerEmail = 'owner@example.com';
    const memberEmail = 'member@example.com';
    const password = 'password123';

    const ownerRegisterResponse = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: ownerEmail, password, name: 'Owner User' })
      .expect(201);
    const ownerAuth = ownerRegisterResponse.body as AuthBody;

    const memberRegisterResponse = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: memberEmail, password, name: 'Member User' })
      .expect(201);
    const memberAuth = memberRegisterResponse.body as AuthBody;

    const firstOrgResponse = await request(app.getHttpServer())
      .post('/organizations')
      .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
      .send({ name: 'North Division' })
      .expect(201);
    const firstOrganization = firstOrgResponse.body as OrganizationBody;

    const secondOrgResponse = await request(app.getHttpServer())
      .post('/organizations')
      .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
      .send({ name: 'South Division' })
      .expect(201);
    const secondOrganization = secondOrgResponse.body as OrganizationBody;

    expect(firstOrganization).toMatchObject({
      name: 'North Division',
      role: 'owner',
    });
    expect(secondOrganization).toMatchObject({
      name: 'South Division',
      role: 'owner',
    });

    const ownerOrganizationsResponse = await request(app.getHttpServer())
      .get('/organizations')
      .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
      .expect(200);

    expect(ownerOrganizationsResponse.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: firstOrganization.id, role: 'owner' }),
        expect.objectContaining({ id: secondOrganization.id, role: 'owner' }),
      ]),
    );

    const inviteResponse = await request(app.getHttpServer())
      .post(`/organizations/${firstOrganization.id}/invites`)
      .set('Authorization', `Bearer ${ownerAuth.accessToken}`)
      .send({ email: memberEmail })
      .expect(201);
    const invite = inviteResponse.body as InviteBody;

    expect(invite).toMatchObject({
      organizationId: firstOrganization.id,
      email: memberEmail,
      status: 'pending',
    });

    const acceptInviteResponse = await request(app.getHttpServer())
      .post(`/organizations/invites/${invite.id}/accept`)
      .set('Authorization', `Bearer ${memberAuth.accessToken}`)
      .expect(201);

    expect(acceptInviteResponse.body).toMatchObject({
      id: firstOrganization.id,
      name: 'North Division',
      role: 'member',
    });

    const memberOrganizationsResponse = await request(app.getHttpServer())
      .get('/organizations')
      .set('Authorization', `Bearer ${memberAuth.accessToken}`)
      .expect(200);

    expect(memberOrganizationsResponse.body).toEqual([
      expect.objectContaining({
        id: firstOrganization.id,
        name: 'North Division',
        role: 'member',
      }),
    ]);
  });

  it('supports organization-level omnichannel lead intake with mock sync and direct ingestion', async () => {
    const email = 'lead-owner@example.com';
    const password = 'password123';

    const registerResponse = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password, name: 'Lead Owner' })
      .expect(201);
    const auth = registerResponse.body as AuthBody;

    const organizationResponse = await request(app.getHttpServer())
      .post('/organizations')
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ name: 'Lead Ops' })
      .expect(201);
    const organization = organizationResponse.body as OrganizationBody;

    const settingsResponse = await request(app.getHttpServer())
      .get(`/organizations/${organization.id}/lead-intake/settings`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .expect(200);
    const defaultSettings = settingsResponse.body as LeadIntakeSettingsBody;

    expect(defaultSettings.organizationId).toBe(organization.id);
    expect(defaultSettings.channels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: 'gmail', enabled: false }),
        expect.objectContaining({ channel: 'whatsapp', enabled: false }),
        expect.objectContaining({ channel: 'meta', enabled: false }),
        expect.objectContaining({ channel: 'tiktok', enabled: false }),
      ]),
    );

    const updateSettingsResponse = await request(app.getHttpServer())
      .put(`/organizations/${organization.id}/lead-intake/settings`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({
        channels: [
          {
            channel: 'gmail',
            enabled: true,
            mode: 'mock',
            externalAccountId: 'sales@gmt5.test',
            config: { folder: 'inquiries' },
          },
          {
            channel: 'whatsapp',
            enabled: true,
            mode: 'mock',
            externalAccountId: '+14155550123',
          },
          {
            channel: 'meta',
            enabled: true,
            mode: 'mock',
            externalAccountId: 'meta-page-01',
          },
          {
            channel: 'tiktok',
            enabled: true,
            mode: 'mock',
            externalAccountId: 'tiktok-account-01',
          },
        ],
      })
      .expect(200);
    const updatedSettings =
      updateSettingsResponse.body as LeadIntakeSettingsBody;

    expect(updatedSettings.channels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          channel: 'gmail',
          enabled: true,
          mode: 'mock',
          externalAccountId: 'sales@gmt5.test',
        }),
        expect.objectContaining({
          channel: 'whatsapp',
          enabled: true,
          mode: 'mock',
        }),
      ]),
    );

    const mockSyncResponse = await request(app.getHttpServer())
      .post(`/organizations/${organization.id}/lead-intake/sync/gmail`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({ mockCount: 2 })
      .expect(201);
    const mockLeads = mockSyncResponse.body as LeadBody[];

    expect(mockLeads).toHaveLength(2);
    expect(mockLeads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          organizationId: organization.id,
          channel: 'gmail',
        }),
      ]),
    );

    const directIngestResponse = await request(app.getHttpServer())
      .post(`/organizations/${organization.id}/lead-intake/ingest/meta`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .send({
        externalLeadId: 'meta-live-001',
        fullName: 'Casey Prospect',
        email: 'casey@example.com',
        phone: '+14155550199',
        message: 'Need a quote for a ground-up construction project.',
        sourcePage: 'facebook-instant-form',
        campaignName: 'Meta Summer Push',
        metadata: { adSetId: 'adset-7', mock: false },
        inquiredAt: '2025-01-15T10:30:00.000Z',
      })
      .expect(201);
    const ingestedLead = directIngestResponse.body as LeadBody;

    expect(ingestedLead).toMatchObject({
      organizationId: organization.id,
      channel: 'meta',
      externalLeadId: 'meta-live-001',
      fullName: 'Casey Prospect',
      email: 'casey@example.com',
    });

    const leadsResponse = await request(app.getHttpServer())
      .get(`/organizations/${organization.id}/lead-intake/leads`)
      .set('Authorization', `Bearer ${auth.accessToken}`)
      .expect(200);

    expect(leadsResponse.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          organizationId: organization.id,
          channel: 'gmail',
        }),
        expect.objectContaining({
          organizationId: organization.id,
          channel: 'meta',
          externalLeadId: 'meta-live-001',
        }),
      ]),
    );
  });

  afterAll(async () => {
    await app?.close();
  });
});
