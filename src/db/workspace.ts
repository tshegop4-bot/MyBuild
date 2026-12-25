import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  clients,
  companies,
  companyDirectors,
  dailyLogs,
  dispatches,
  estimates,
  leads,
  projects,
  subcontractorDocs,
  subcontractors,
  tenderDocs,
  tenderOpportunities,
  tenderProfiles,
  users,
} from './schema.ts';
import {
  clampStr,
  ClientAccount,
  Company,
  CompanyDirector,
  ConstructionProject,
  EstimateBid,
  FieldLog,
  LeadDeal,
  PlanTier,
  sanitizeId,
  Subcontractor,
  SubcontractorDispatch,
  SubcontractorDocument,
  TenderComplianceProfile,
  TenderOpportunity,
  TenderVaultDocument,
  TenderWorkflowStatus,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types/crm.ts';

export const COVER_COMMERCIAL = '/src/assets/images/project_commercial_complex_1797249779326.jpg';
export const COVER_INDUSTRIAL = '/src/assets/images/project_industrial_hub_1797249778775.jpg';

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

function toIso(d: Date | string): string {
  return d instanceof Date ? d.toISOString() : String(d);
}

function serializeTimestamps<T extends { createdAt: Date | string; updatedAt: Date | string }>(
  row: T,
): Omit<T, 'createdAt' | 'updatedAt'> & { createdAt: string; updatedAt: string } {
  return {
    ...row,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function rethrowDomainError(error: unknown): void {
  if (
    error instanceof Error &&
    (error.message.includes('Workspace not found') ||
      error.message.includes('access denied') ||
      error.message.includes('Invalid resource') ||
      error.message.includes('Director full name'))
  ) {
    throw error;
  }
}

function dbError(label: string, error: unknown): never {
  console.error(`${label}:`, error);
  throw new Error('Database operation failed. Please try again.', { cause: error });
}

async function assertCompanyOwnership(companyId: string, uid: string) {
  const [company] = await db
    .select()
    .from(companies)
    .where(and(eq(companies.id, companyId), eq(companies.ownerId, uid)))
    .limit(1);
  if (!company) {
    throw new Error('Workspace not found or access denied.');
  }
  return company;
}

export async function ensureUserAndDefaultCompanySql(input: {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
}): Promise<{
  profile: UserProfile;
  companies: Company[];
  activeCompany: Company;
}> {
  try {
    const uid = sanitizeId(input.uid);
    const displayName = clampStr(input.displayName || 'Project Principal', VALIDATION_LIMITS.displayNameMax);
    const email = clampStr(input.email || '', VALIDATION_LIMITS.emailMax);
    const photoURL = clampStr(input.photoURL || '', 500);

    const [upsertedUser] = await db
      .insert(users)
      .values({
        uid,
        displayName,
        email,
        photoURL,
        role: 'owner',
        activeCompanyId: '',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          displayName,
          email,
          photoURL,
          updatedAt: new Date(),
        },
      })
      .returning();

    let userCompanies = await db
      .select()
      .from(companies)
      .where(eq(companies.ownerId, uid))
      .orderBy(desc(companies.createdAt))
      .limit(20);

    let activeCompanyId = upsertedUser.activeCompanyId || '';

    if (userCompanies.length === 0) {
      const defaultCompanyId = sanitizeId(`comp_${uid}`);
      const defaultName = input.displayName
        ? `${clampStr(input.displayName.split(' ')[0], 40)} Construction Group`
        : 'Apex Builders Group';

      const [created] = await db
        .insert(companies)
        .values({
          id: defaultCompanyId,
          ownerId: uid,
          name: clampStr(defaultName, VALIDATION_LIMITS.companyNameMax),
          licenseNumber: 'CIDB-409281-GB',
          region: 'Gauteng Corridor',
          planTier: 'Operations',
          annualRevenueTarget: 18500000,
          seededDemo: false,
        })
        .onConflictDoNothing()
        .returning();

      if (created) {
        userCompanies = [created];
        activeCompanyId = created.id;
      } else {
        userCompanies = await db
          .select()
          .from(companies)
          .where(eq(companies.ownerId, uid))
          .orderBy(desc(companies.createdAt))
          .limit(20);
      }

      if (userCompanies.length > 0) {
        activeCompanyId = userCompanies[0].id;
        await db
          .update(users)
          .set({ activeCompanyId, updatedAt: new Date() })
          .where(eq(users.uid, uid));
      }
    }

    const activeRow =
      userCompanies.find((c) => c.id === activeCompanyId) || userCompanies[0];

    if (!activeRow) {
      throw new Error('Workspace not found or access denied.');
    }

    return {
      profile: {
        uid: upsertedUser.uid,
        displayName: upsertedUser.displayName,
        email: upsertedUser.email,
        photoURL: upsertedUser.photoURL,
        role: (upsertedUser.role as 'owner' | 'manager') || 'owner',
        activeCompanyId: activeRow.id,
        createdAt: toIso(upsertedUser.createdAt),
        updatedAt: toIso(upsertedUser.updatedAt),
      },
      companies: userCompanies.map((c) => ({
        ...serializeTimestamps(c),
        planTier: c.planTier as PlanTier,
      })),
      activeCompany: {
        ...serializeTimestamps(activeRow),
        planTier: activeRow.planTier as PlanTier,
      },
    };
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL ensureUserAndDefaultCompany failed', error);
  }
}

export async function createCompanyWorkspaceSql(
  uid: string,
  input: {
    name: string;
    licenseNumber: string;
    region: string;
    planTier: PlanTier;
    annualRevenueTarget: number;
  },
): Promise<Company> {
  try {
    const companyId = makeDocId('comp');
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(companies)
        .values({
          id: companyId,
          ownerId: uid,
          name: clampStr(input.name, VALIDATION_LIMITS.companyNameMax),
          licenseNumber: clampStr(input.licenseNumber, VALIDATION_LIMITS.licenseMax),
          region: clampStr(input.region, VALIDATION_LIMITS.regionMax),
          planTier: input.planTier,
          annualRevenueTarget: Math.max(0, Number(input.annualRevenueTarget) || 0),
          seededDemo: false,
        })
        .returning();

      await tx
        .update(users)
        .set({ activeCompanyId: companyId, updatedAt: new Date() })
        .where(eq(users.uid, uid));

      return row;
    });

    return {
      ...serializeTimestamps(created),
      planTier: created.planTier as PlanTier,
    };
  } catch (error) {
    dbError('SQL createCompanyWorkspace failed', error);
  }
}

export async function switchActiveCompanySql(uid: string, companyId: string): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(users)
      .set({ activeCompanyId: cid, updatedAt: new Date() })
      .where(eq(users.uid, uid));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL switchActiveCompany failed', error);
  }
}

export async function updateCompanySettingsSql(
  uid: string,
  companyId: string,
  input: {
    name: string;
    licenseNumber: string;
    region: string;
    annualRevenueTarget: number;
  },
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(companies)
      .set({
        name: clampStr(input.name, VALIDATION_LIMITS.companyNameMax),
        licenseNumber: clampStr(input.licenseNumber, VALIDATION_LIMITS.licenseMax),
        region: clampStr(input.region, VALIDATION_LIMITS.regionMax),
        annualRevenueTarget: Math.max(0, Number(input.annualRevenueTarget) || 0),
        updatedAt: new Date(),
      })
      .where(and(eq(companies.id, cid), eq(companies.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateCompanySettings failed', error);
  }
}

export async function updateCompanyPlanTierSql(
  uid: string,
  companyId: string,
  planTier: PlanTier,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(companies)
      .set({ planTier, updatedAt: new Date() })
      .where(and(eq(companies.id, cid), eq(companies.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateCompanyPlanTier failed', error);
  }
}

export async function loadWorkspaceDatasetSql(uid: string, companyId: string) {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);

    const [
      clientRows,
      leadRows,
      projectRows,
      estimateRows,
      subRows,
      subDocRows,
      dispatchRows,
      logRows,
      tProfileRows,
      tDocRows,
      tOppRows,
      directorRows,
    ] = await Promise.all([
      db.select().from(clients).where(and(eq(clients.companyId, cid), eq(clients.ownerId, uid))).orderBy(desc(clients.createdAt)).limit(100),
      db.select().from(leads).where(and(eq(leads.companyId, cid), eq(leads.ownerId, uid))).orderBy(desc(leads.createdAt)).limit(100),
      db.select().from(projects).where(and(eq(projects.companyId, cid), eq(projects.ownerId, uid))).orderBy(desc(projects.createdAt)).limit(100),
      db.select().from(estimates).where(and(eq(estimates.companyId, cid), eq(estimates.ownerId, uid))).orderBy(desc(estimates.createdAt)).limit(100),
      db.select().from(subcontractors).where(and(eq(subcontractors.companyId, cid), eq(subcontractors.ownerId, uid))).orderBy(desc(subcontractors.createdAt)).limit(100),
      db.select().from(subcontractorDocs).where(and(eq(subcontractorDocs.companyId, cid), eq(subcontractorDocs.ownerId, uid))).orderBy(desc(subcontractorDocs.createdAt)).limit(100),
      db.select().from(dispatches).where(and(eq(dispatches.companyId, cid), eq(dispatches.ownerId, uid))).orderBy(desc(dispatches.createdAt)).limit(100),
      db.select().from(dailyLogs).where(and(eq(dailyLogs.companyId, cid), eq(dailyLogs.ownerId, uid))).orderBy(desc(dailyLogs.createdAt)).limit(100),
      db.select().from(tenderProfiles).where(and(eq(tenderProfiles.companyId, cid), eq(tenderProfiles.ownerId, uid))).orderBy(desc(tenderProfiles.createdAt)).limit(20),
      db.select().from(tenderDocs).where(and(eq(tenderDocs.companyId, cid), eq(tenderDocs.ownerId, uid))).orderBy(desc(tenderDocs.createdAt)).limit(100),
      db.select().from(tenderOpportunities).where(and(eq(tenderOpportunities.companyId, cid), eq(tenderOpportunities.ownerId, uid))).orderBy(desc(tenderOpportunities.createdAt)).limit(100),
      db.select().from(companyDirectors).where(and(eq(companyDirectors.companyId, cid), eq(companyDirectors.ownerId, uid))).orderBy(desc(companyDirectors.createdAt)).limit(50),
    ]);

    return {
      clients: clientRows.map(serializeTimestamps) as ClientAccount[],
      leads: leadRows.map(serializeTimestamps) as LeadDeal[],
      projects: projectRows.map(serializeTimestamps) as ConstructionProject[],
      estimates: estimateRows.map(serializeTimestamps) as EstimateBid[],
      subcontractors: subRows.map(serializeTimestamps) as Subcontractor[],
      subcontractorDocs: subDocRows.map(serializeTimestamps) as SubcontractorDocument[],
      dispatches: dispatchRows.map(serializeTimestamps) as SubcontractorDispatch[],
      dailyLogs: logRows.map(serializeTimestamps) as FieldLog[],
      tenderProfiles: tProfileRows.map(serializeTimestamps) as TenderComplianceProfile[],
      tenderDocs: tDocRows.map(serializeTimestamps) as TenderVaultDocument[],
      tenderOpportunities: tOppRows.map(serializeTimestamps) as TenderOpportunity[],
      companyDirectors: directorRows.map(serializeTimestamps) as CompanyDirector[],
    };
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL loadWorkspaceDataset failed', error);
  }
}

export async function seedSampleDatasetSql(uid: string, companyId: string): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    const company = await assertCompanyOwnership(cid, uid);
    if (company.seededDemo) return;

    const client1Id = makeDocId('cli');
    const client2Id = makeDocId('cli');
    const proj1Id = makeDocId('prj');
    const proj2Id = makeDocId('prj');
    const lead1Id = makeDocId('lead');
    const lead2Id = makeDocId('lead');
    const lead3Id = makeDocId('lead');
    const estId = makeDocId('est');
    const subId = makeDocId('sub');
    const logId = makeDocId('log');

    await db.transaction(async (tx) => {
      await tx.insert(clients).values([
        {
          id: client1Id,
          companyId: cid,
          ownerId: uid,
          organizationName: 'Meridian Logistics Properties SA',
          primaryContact: 'Hannah Kowalski',
          email: 'h.kowalski@meridianlogistics.example',
          phone: '+27 11 555 0194',
          billingAddress: '480 Rivonia Blvd, Sandton, Johannesburg, GP',
          sector: 'Industrial',
          status: 'active',
        },
        {
          id: client2Id,
          companyId: cid,
          ownerId: uid,
          organizationName: 'Table Bay Timber & Health Partners',
          primaryContact: 'Marcus Vance',
          email: 'mvance@tablebaypartners.example',
          phone: '+27 21 555 0148',
          billingAddress: '112 Dock Road, Foreshore, Cape Town, WC',
          sector: 'Commercial',
          status: 'active',
        },
      ]);

      await tx.insert(projects).values([
        {
          id: proj1Id,
          companyId: cid,
          ownerId: uid,
          projectCode: 'PRJ-2601',
          name: 'Table Bay Mass-Timber Medical Plaza',
          clientName: 'Table Bay Timber & Health Partners',
          siteAddress: '740 Century Way, Century City, Cape Town, WC',
          status: 'active',
          contractValue: 8450000,
          spentToDate: 5210000,
          progressPct: 64,
          superintendent: 'Derrick Holloway',
          startDate: '2026-04-10',
          targetEndDate: '2027-03-15',
          coverImage: COVER_COMMERCIAL,
        },
        {
          id: proj2Id,
          companyId: cid,
          ownerId: uid,
          projectCode: 'PRJ-2604',
          name: 'Meridian Cold-Chain Fulfillment Hub',
          clientName: 'Meridian Logistics Properties SA',
          siteAddress: '2190 Freight Way, Linbro Park, Johannesburg, GP',
          status: 'inspection',
          contractValue: 5900000,
          spentToDate: 4780000,
          progressPct: 82,
          superintendent: 'Elena Rostova',
          startDate: '2026-02-02',
          targetEndDate: '2027-01-20',
          coverImage: COVER_INDUSTRIAL,
        },
      ]);

      await tx.insert(leads).values([
        {
          id: lead1Id,
          companyId: cid,
          ownerId: uid,
          title: 'eThekwini Municipal Water Annex',
          clientName: 'eThekwini Public Works Directorate',
          contactEmail: 'procurement@ethekwini-works.example',
          contactPhone: '+27 31 555 0112',
          projectType: 'Civic',
          stage: 'bid-submitted',
          estimatedValue: 4250000,
          probability: 65,
          targetCloseDate: '2027-01-18',
          notes: 'Structural concrete basin + SCADA control building. Bid guarantee delivered.',
        },
        {
          id: lead2Id,
          companyId: cid,
          ownerId: uid,
          title: 'Rosebank Corporate TI Floors 4-7',
          clientName: 'Kestrel Capital Group',
          contactEmail: 'facilities@kestrelcap.example',
          contactPhone: '+27 11 555 0188',
          projectType: 'Tenant Improvement',
          stage: 'estimating',
          estimatedValue: 1850000,
          probability: 50,
          targetCloseDate: '2027-02-05',
          notes: 'MEP rough-in and acoustic glazing package under review with subs.',
        },
        {
          id: lead3Id,
          companyId: cid,
          ownerId: uid,
          title: 'Wadeville Steel Fabrication Expansion',
          clientName: 'IronBridge Manufacturing SA',
          contactEmail: 'ops@ironbridge.example',
          contactPhone: '+27 11 555 0177',
          projectType: 'Industrial',
          stage: 'site-walk',
          estimatedValue: 3100000,
          probability: 35,
          targetCloseDate: '2027-02-24',
          notes: 'Heavy crane bay slab reinforcement and 12.2m clear-height erection.',
        },
      ]);

      await tx.insert(estimates).values({
        id: estId,
        companyId: cid,
        ownerId: uid,
        estimateCode: 'EST-2619',
        title: 'Rosebank Acoustic Glazing & MEP Package',
        clientName: 'Kestrel Capital Group',
        status: 'sent',
        laborCost: 480000,
        materialCost: 620000,
        subCost: 540000,
        overheadPct: 12,
        totalAmount: 1836800,
        validUntil: '2027-01-30',
        scopeSummary:
          'Includes demountable glass partitions, VRF ductwork revisions, and night-shift core drilling.',
      });

      await tx.insert(subcontractors).values({
        id: subId,
        companyId: cid,
        ownerId: uid,
        companyName: 'Highveld Structural Steel',
        trade: 'Structural Steel',
        contactName: 'Trevor Lindqvist',
        email: 'tlindqvist@highveldsteel.example',
        phone: '+27 11 555 0162',
        licenseNumber: 'SAISC-88412',
        insuranceExpiry: '2027-06-30',
        coiStatus: 'verified',
        rating: 5,
      });

      await tx.insert(dailyLogs).values({
        id: logId,
        companyId: cid,
        ownerId: uid,
        projectId: proj1Id,
        projectName: 'Table Bay Mass-Timber Medical Plaza',
        logType: 'rfi',
        title: 'RFI-042: Level 4 Glulam Beam Pocket Clearance',
        summary:
          'Requested structural engineer sign-off on 18mm shim plate detail at Gridline C-7 prior to crane pick.',
        weather: 'Partly Cloudy · 21°C',
        crewCount: 34,
        status: 'open',
        impactAmount: 14500,
        logDate: new Date().toISOString().slice(0, 10),
      });

      await tx
        .update(companies)
        .set({ seededDemo: true, updatedAt: new Date() })
        .where(and(eq(companies.id, cid), eq(companies.ownerId, uid)));
    });
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL seedSampleDataset failed', error);
  }
}

export async function saveClientSql(
  uid: string,
  companyId: string,
  data: Omit<ClientAccount, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('cli');
    const payload = {
      organizationName: clampStr(data.organizationName, VALIDATION_LIMITS.orgNameMax),
      primaryContact: clampStr(data.primaryContact, VALIDATION_LIMITS.displayNameMax),
      email: clampStr(data.email, VALIDATION_LIMITS.emailMax),
      phone: clampStr(data.phone, VALIDATION_LIMITS.phoneMax),
      billingAddress: clampStr(data.billingAddress, VALIDATION_LIMITS.addressMax),
      sector: data.sector,
      status: data.status,
    };

    if (existingId) {
      await db
        .update(clients)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(clients.id, id), eq(clients.companyId, cid), eq(clients.ownerId, uid)));
    } else {
      await db.insert(clients).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveClient failed', error);
  }
}

export async function saveLeadSql(
  uid: string,
  companyId: string,
  data: Omit<LeadDeal, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('lead');
    const payload = {
      title: clampStr(data.title, VALIDATION_LIMITS.titleMax),
      clientName: clampStr(data.clientName, VALIDATION_LIMITS.orgNameMax),
      contactEmail: clampStr(data.contactEmail, VALIDATION_LIMITS.emailMax),
      contactPhone: clampStr(data.contactPhone, VALIDATION_LIMITS.phoneMax),
      projectType: data.projectType,
      stage: data.stage,
      estimatedValue: Math.max(0, Number(data.estimatedValue) || 0),
      probability: Math.min(100, Math.max(0, Math.round(Number(data.probability) || 0))),
      targetCloseDate: clampStr(data.targetCloseDate, VALIDATION_LIMITS.dateMax),
      notes: clampStr(data.notes, VALIDATION_LIMITS.notesMax),
    };

    if (existingId) {
      await db
        .update(leads)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(leads.id, id), eq(leads.companyId, cid), eq(leads.ownerId, uid)));
    } else {
      await db.insert(leads).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveLead failed', error);
  }
}

export async function updateLeadStageSql(
  uid: string,
  companyId: string,
  leadId: string,
  stage: LeadDeal['stage'],
  probability: number,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(leads)
      .set({
        stage,
        probability: Math.min(100, Math.max(0, Math.round(probability))),
        updatedAt: new Date(),
      })
      .where(and(eq(leads.id, sanitizeId(leadId)), eq(leads.companyId, cid), eq(leads.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateLeadStage failed', error);
  }
}

export async function saveProjectSql(
  uid: string,
  companyId: string,
  data: Omit<ConstructionProject, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('prj');
    const payload = {
      projectCode: clampStr(data.projectCode, VALIDATION_LIMITS.codeMax),
      name: clampStr(data.name, VALIDATION_LIMITS.titleMax),
      clientName: clampStr(data.clientName, VALIDATION_LIMITS.orgNameMax),
      siteAddress: clampStr(data.siteAddress, VALIDATION_LIMITS.addressMax),
      status: data.status,
      contractValue: Math.max(0, Number(data.contractValue) || 0),
      spentToDate: Math.max(0, Number(data.spentToDate) || 0),
      progressPct: Math.min(100, Math.max(0, Math.round(Number(data.progressPct) || 0))),
      superintendent: clampStr(data.superintendent, VALIDATION_LIMITS.displayNameMax),
      startDate: clampStr(data.startDate, VALIDATION_LIMITS.dateMax),
      targetEndDate: clampStr(data.targetEndDate, VALIDATION_LIMITS.dateMax),
      coverImage: clampStr(data.coverImage || COVER_COMMERCIAL, VALIDATION_LIMITS.imageMax),
    };

    if (existingId) {
      await db
        .update(projects)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(projects.id, id), eq(projects.companyId, cid), eq(projects.ownerId, uid)));
    } else {
      await db.insert(projects).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveProject failed', error);
  }
}

export async function saveEstimateSql(
  uid: string,
  companyId: string,
  data: Omit<EstimateBid, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('est');
    const labor = Math.max(0, Number(data.laborCost) || 0);
    const material = Math.max(0, Number(data.materialCost) || 0);
    const sub = Math.max(0, Number(data.subCost) || 0);
    const overhead = Math.min(100, Math.max(0, Number(data.overheadPct) || 0));
    const total = Math.round((labor + material + sub) * (1 + overhead / 100));

    const payload = {
      estimateCode: clampStr(data.estimateCode, VALIDATION_LIMITS.codeMax),
      title: clampStr(data.title, VALIDATION_LIMITS.titleMax),
      clientName: clampStr(data.clientName, VALIDATION_LIMITS.orgNameMax),
      status: data.status,
      laborCost: labor,
      materialCost: material,
      subCost: sub,
      overheadPct: overhead,
      totalAmount: total,
      validUntil: clampStr(data.validUntil, VALIDATION_LIMITS.dateMax),
      scopeSummary: clampStr(data.scopeSummary, VALIDATION_LIMITS.notesMax),
    };

    if (existingId) {
      await db
        .update(estimates)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(estimates.id, id), eq(estimates.companyId, cid), eq(estimates.ownerId, uid)));
    } else {
      await db.insert(estimates).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveEstimate failed', error);
  }
}

export async function updateEstimateStatusSql(
  uid: string,
  companyId: string,
  estimateId: string,
  status: EstimateBid['status'],
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(estimates)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(estimates.id, sanitizeId(estimateId)), eq(estimates.companyId, cid), eq(estimates.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateEstimateStatus failed', error);
  }
}

export async function saveSubcontractorSql(
  uid: string,
  companyId: string,
  data: Omit<Subcontractor, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('sub');
    const payload = {
      companyName: clampStr(data.companyName, VALIDATION_LIMITS.orgNameMax),
      trade: data.trade,
      contactName: clampStr(data.contactName, VALIDATION_LIMITS.displayNameMax),
      email: clampStr(data.email, VALIDATION_LIMITS.emailMax),
      phone: clampStr(data.phone, VALIDATION_LIMITS.phoneMax),
      licenseNumber: clampStr(data.licenseNumber, VALIDATION_LIMITS.licenseMax),
      insuranceExpiry: clampStr(data.insuranceExpiry, VALIDATION_LIMITS.dateMax),
      coiStatus: data.coiStatus,
      rating: Math.min(5, Math.max(1, Math.round(Number(data.rating) || 5))),
    };

    if (existingId) {
      await db
        .update(subcontractors)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(subcontractors.id, id), eq(subcontractors.companyId, cid), eq(subcontractors.ownerId, uid)));
    } else {
      await db.insert(subcontractors).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveSubcontractor failed', error);
  }
}

export async function saveFieldLogSql(
  uid: string,
  companyId: string,
  data: Omit<FieldLog, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('log');
    const projectId = sanitizeId(data.projectId);
    const [projRow] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.companyId, cid), eq(projects.ownerId, uid)))
      .limit(1);
    if (!projRow) {
      throw new Error('Invalid resource: Referenced project not found in this workspace.');
    }

    const payload = {
      projectId,
      projectName: clampStr(data.projectName, VALIDATION_LIMITS.titleMax),
      logType: data.logType,
      title: clampStr(data.title, VALIDATION_LIMITS.titleMax),
      summary: clampStr(data.summary, VALIDATION_LIMITS.summaryMax),
      weather: clampStr(data.weather, VALIDATION_LIMITS.weatherMax),
      crewCount: Math.max(0, Math.round(Number(data.crewCount) || 0)),
      status: data.status,
      impactAmount: Number(data.impactAmount) || 0,
      logDate: clampStr(data.logDate, VALIDATION_LIMITS.dateMax),
    };

    if (existingId) {
      await db
        .update(dailyLogs)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(dailyLogs.id, id), eq(dailyLogs.companyId, cid), eq(dailyLogs.ownerId, uid)));
    } else {
      await db.insert(dailyLogs).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveFieldLog failed', error);
  }
}

export async function updateFieldLogStatusSql(
  uid: string,
  companyId: string,
  logId: string,
  status: FieldLog['status'],
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(dailyLogs)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(dailyLogs.id, sanitizeId(logId)), eq(dailyLogs.companyId, cid), eq(dailyLogs.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateFieldLogStatus failed', error);
  }
}

export async function saveSubcontractorDocSql(
  uid: string,
  companyId: string,
  data: Omit<SubcontractorDocument, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  syncParentCoi: boolean,
): Promise<string> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = makeDocId('sdoc');
    const subId = sanitizeId(data.subcontractorId);
    const [subRow] = await db
      .select({ id: subcontractors.id })
      .from(subcontractors)
      .where(and(eq(subcontractors.id, subId), eq(subcontractors.companyId, cid), eq(subcontractors.ownerId, uid)))
      .limit(1);
    if (!subRow) {
      throw new Error('Invalid resource: Referenced subcontractor not found in this workspace.');
    }

    await db.transaction(async (tx) => {
      await tx.insert(subcontractorDocs).values({
        id,
        companyId: cid,
        ownerId: uid,
        subcontractorId: subId,
        subcontractorName: clampStr(data.subcontractorName, VALIDATION_LIMITS.orgNameMax),
        docType: data.docType,
        fileName: clampStr(data.fileName, VALIDATION_LIMITS.fileNameMax),
        fileSizeBytes: Math.max(0, Math.round(Number(data.fileSizeBytes) || 0)),
        mimeType: clampStr(data.mimeType || 'application/pdf', VALIDATION_LIMITS.mimeTypeMax),
        policyNumber: clampStr(data.policyNumber, VALIDATION_LIMITS.licenseMax),
        coverageLimit: Math.max(0, Number(data.coverageLimit) || 0),
        expirationDate: clampStr(data.expirationDate, VALIDATION_LIMITS.dateMax),
        complianceStatus: data.complianceStatus,
      });

      if (syncParentCoi) {
        const mappedCoi =
          data.complianceStatus === 'verified'
            ? 'verified'
            : data.complianceStatus === 'expired'
              ? 'expired'
              : 'expiring';
        await tx
          .update(subcontractors)
          .set({
            coiStatus: mappedCoi,
            insuranceExpiry: clampStr(data.expirationDate, VALIDATION_LIMITS.dateMax),
            updatedAt: new Date(),
          })
          .where(and(eq(subcontractors.id, subId), eq(subcontractors.companyId, cid), eq(subcontractors.ownerId, uid)));
      }
    });

    return id;
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveSubcontractorDoc failed', error);
  }
}

export async function updateSubcontractorDocStatusSql(
  uid: string,
  companyId: string,
  docId: string,
  subcontractorId: string,
  complianceStatus: SubcontractorDocument['complianceStatus'],
  expirationDate: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const subId = sanitizeId(subcontractorId);
    const exp = clampStr(expirationDate, VALIDATION_LIMITS.dateMax);

    await db.transaction(async (tx) => {
      await tx
        .update(subcontractorDocs)
        .set({ complianceStatus, expirationDate: exp, updatedAt: new Date() })
        .where(and(eq(subcontractorDocs.id, sanitizeId(docId)), eq(subcontractorDocs.companyId, cid), eq(subcontractorDocs.ownerId, uid)));

      await tx
        .update(subcontractors)
        .set({
          coiStatus:
            complianceStatus === 'verified'
              ? 'verified'
              : complianceStatus === 'expired'
                ? 'expired'
                : 'expiring',
          insuranceExpiry: exp,
          updatedAt: new Date(),
        })
        .where(and(eq(subcontractors.id, subId), eq(subcontractors.companyId, cid), eq(subcontractors.ownerId, uid)));
    });
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateSubcontractorDocStatus failed', error);
  }
}

export async function saveDispatchSql(
  uid: string,
  companyId: string,
  data: Omit<SubcontractorDispatch, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('dsp');
    const subcontractorId = sanitizeId(data.subcontractorId);
    const projectId = sanitizeId(data.projectId);

    const [[subRow], [projRow]] = await Promise.all([
      db
        .select({ id: subcontractors.id })
        .from(subcontractors)
        .where(and(eq(subcontractors.id, subcontractorId), eq(subcontractors.companyId, cid), eq(subcontractors.ownerId, uid)))
        .limit(1),
      db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, projectId), eq(projects.companyId, cid), eq(projects.ownerId, uid)))
        .limit(1),
    ]);

    if (!subRow) {
      throw new Error('Invalid resource: Referenced subcontractor not found in this workspace.');
    }
    if (!projRow) {
      throw new Error('Invalid resource: Referenced project not found in this workspace.');
    }

    const payload = {
      subcontractorId,
      subcontractorName: clampStr(data.subcontractorName, VALIDATION_LIMITS.orgNameMax),
      trade: data.trade,
      projectId,
      projectName: clampStr(data.projectName, VALIDATION_LIMITS.titleMax),
      scopeTask: clampStr(data.scopeTask, VALIDATION_LIMITS.scopeTaskMax),
      shiftDate: clampStr(data.shiftDate, VALIDATION_LIMITS.dateMax),
      endDate: clampStr(data.endDate, VALIDATION_LIMITS.dateMax),
      crewSize: Math.max(1, Math.round(Number(data.crewSize) || 1)),
      dispatchStatus: data.dispatchStatus,
      notes: clampStr(data.notes, VALIDATION_LIMITS.dispatchNotesMax),
    };

    if (existingId) {
      await db
        .update(dispatches)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(dispatches.id, id), eq(dispatches.companyId, cid), eq(dispatches.ownerId, uid)));
    } else {
      await db.insert(dispatches).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveDispatch failed', error);
  }
}

export async function updateDispatchStatusSql(
  uid: string,
  companyId: string,
  dispatchId: string,
  dispatchStatus: SubcontractorDispatch['dispatchStatus'],
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(dispatches)
      .set({ dispatchStatus, updatedAt: new Date() })
      .where(and(eq(dispatches.id, sanitizeId(dispatchId)), eq(dispatches.companyId, cid), eq(dispatches.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateDispatchStatus failed', error);
  }
}

export async function saveTenderProfileSql(
  uid: string,
  companyId: string,
  data: Partial<Omit<TenderComplianceProfile, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
  existingId?: string,
): Promise<string> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : sanitizeId(`tprof_${cid}`);

    const [existingRow] = await db
      .select()
      .from(tenderProfiles)
      .where(
        and(
          eq(tenderProfiles.id, id),
          eq(tenderProfiles.companyId, cid),
          eq(tenderProfiles.ownerId, uid),
        ),
      )
      .limit(1);

    const pickStr = (incoming: string | undefined, fallback: string | undefined, max: number) =>
      clampStr(incoming !== undefined ? incoming : fallback || '', max);

    const payload = {
      csdNumber: pickStr(data.csdNumber, existingRow?.csdNumber, VALIDATION_LIMITS.tenderCsdMax),
      csdStatus: data.csdStatus ?? (existingRow?.csdStatus as TenderComplianceProfile['csdStatus']) ?? 'Compliant',
      bbbeeLevel: Math.min(
        8,
        Math.max(1, Math.round(Number(data.bbbeeLevel ?? existingRow?.bbbeeLevel ?? 4) || 4)),
      ),
      cidbGrade: pickStr(data.cidbGrade, existingRow?.cidbGrade, VALIDATION_LIMITS.tenderCidbMax),
      cidbCrsNumber: pickStr(
        data.cidbCrsNumber,
        existingRow?.cidbCrsNumber,
        VALIDATION_LIMITS.tenderCsdMax,
      ),
      cipcRegistrationNumber: pickStr(
        data.cipcRegistrationNumber,
        existingRow?.cipcRegistrationNumber,
        VALIDATION_LIMITS.licenseMax,
      ),
      sarsTaxNumber: pickStr(
        data.sarsTaxNumber,
        existingRow?.sarsTaxNumber,
        VALIDATION_LIMITS.tenderCsdMax,
      ),
      taxClearancePin: pickStr(
        data.taxClearancePin,
        existingRow?.taxClearancePin,
        VALIDATION_LIMITS.tenderCsdMax,
      ),
      taxClearanceExpiry: pickStr(
        data.taxClearanceExpiry,
        existingRow?.taxClearanceExpiry,
        VALIDATION_LIMITS.dateMax,
      ),
      uifReferenceNumber: pickStr(
        data.uifReferenceNumber,
        existingRow?.uifReferenceNumber,
        VALIDATION_LIMITS.licenseMax,
      ),
      coidaNumber: pickStr(data.coidaNumber, existingRow?.coidaNumber, VALIDATION_LIMITS.licenseMax),
      physicalAddress: pickStr(
        data.physicalAddress,
        existingRow?.physicalAddress,
        VALIDATION_LIMITS.addressMax,
      ),
      contactPhone: pickStr(
        data.contactPhone,
        existingRow?.contactPhone,
        VALIDATION_LIMITS.phoneMax,
      ),
      primaryProvince: pickStr(
        data.primaryProvince || existingRow?.primaryProvince || 'Gauteng',
        'Gauteng',
        VALIDATION_LIMITS.tenderProvinceMax,
      ),
      coreCapabilities: pickStr(
        data.coreCapabilities,
        existingRow?.coreCapabilities,
        VALIDATION_LIMITS.tenderCapabilitiesMax,
      ),
      alertEmail: pickStr(data.alertEmail, existingRow?.alertEmail, VALIDATION_LIMITS.emailMax),
    };

    await db
      .insert(tenderProfiles)
      .values({ id, companyId: cid, ownerId: uid, ...payload })
      .onConflictDoUpdate({
        target: tenderProfiles.id,
        set: { ...payload, updatedAt: new Date() },
      });
    return id;
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveTenderProfile failed', error);
  }
}

export async function saveCompanyDirectorSql(
  uid: string,
  companyId: string,
  data: Omit<CompanyDirector, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('dir');
    const payload = {
      fullName: clampStr(data.fullName || '', VALIDATION_LIMITS.displayNameMax),
      idNumber: clampStr(data.idNumber || '', VALIDATION_LIMITS.directorIdMax),
      roleTitle: clampStr(data.roleTitle || 'Director', VALIDATION_LIMITS.directorRoleMax),
      shareholdingPct: Math.min(100, Math.max(0, Number(data.shareholdingPct) || 0)),
      email: clampStr(data.email || '', VALIDATION_LIMITS.emailMax),
      phone: clampStr(data.phone || '', VALIDATION_LIMITS.phoneMax),
      idVerified: Boolean(data.idVerified),
    };

    if (payload.fullName.length < 2) {
      throw new Error('Director full name must be at least 2 characters.');
    }

    if (existingId) {
      await db
        .update(companyDirectors)
        .set({ ...payload, updatedAt: new Date() })
        .where(and(eq(companyDirectors.id, id), eq(companyDirectors.companyId, cid), eq(companyDirectors.ownerId, uid)));
    } else {
      await db.insert(companyDirectors).values({ id, companyId: cid, ownerId: uid, ...payload });
    }
    return id;
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Workspace') || error.message.includes('Director'))) {
      throw error;
    }
    dbError('SQL saveCompanyDirector failed', error);
  }
}

export async function saveTenderVaultDocSql(
  uid: string,
  companyId: string,
  data: Omit<TenderVaultDocument, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = makeDocId('tdoc');
    await db.insert(tenderDocs).values({
      id,
      companyId: cid,
      ownerId: uid,
      docType: data.docType,
      fileName: clampStr(data.fileName, VALIDATION_LIMITS.fileNameMax),
      fileSizeBytes: Math.max(0, Math.round(Number(data.fileSizeBytes) || 0)),
      mimeType: clampStr(data.mimeType || 'application/pdf', VALIDATION_LIMITS.mimeTypeMax),
      registrationOrPin: clampStr(data.registrationOrPin, VALIDATION_LIMITS.licenseMax),
      issuer: clampStr(data.issuer, VALIDATION_LIMITS.tenderIssuerMax),
      expirationDate: clampStr(data.expirationDate, VALIDATION_LIMITS.dateMax),
      status: data.status,
      ocrNotes: clampStr(data.ocrNotes, VALIDATION_LIMITS.tenderOcrNotesMax),
    });
    return id;
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveTenderVaultDoc failed', error);
  }
}

export async function updateTenderVaultDocSql(
  uid: string,
  companyId: string,
  docId: string,
  updates: Pick<TenderVaultDocument, 'status' | 'expirationDate' | 'registrationOrPin' | 'ocrNotes'>,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(tenderDocs)
      .set({
        status: updates.status,
        expirationDate: clampStr(updates.expirationDate, VALIDATION_LIMITS.dateMax),
        registrationOrPin: clampStr(updates.registrationOrPin, VALIDATION_LIMITS.licenseMax),
        ocrNotes: clampStr(updates.ocrNotes, VALIDATION_LIMITS.tenderOcrNotesMax),
        updatedAt: new Date(),
      })
      .where(and(eq(tenderDocs.id, sanitizeId(docId)), eq(tenderDocs.companyId, cid), eq(tenderDocs.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateTenderVaultDoc failed', error);
  }
}

export async function saveTenderOpportunitySql(
  uid: string,
  companyId: string,
  data: Omit<TenderOpportunity, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const id = existingId ? sanitizeId(existingId) : makeDocId('tnd');
    const mutableFields = {
      workflowStatus: data.workflowStatus,
      qualified: Boolean(data.qualified),
      matchScore: Math.min(100, Math.max(0, Math.round(Number(data.matchScore) || 0))),
      biddingMethodSuggestion: clampStr(
        data.biddingMethodSuggestion,
        VALIDATION_LIMITS.tenderBiddingMethodMax,
      ),
      rationaleSummary: clampStr(data.rationaleSummary, VALIDATION_LIMITS.tenderRationaleMax),
      missingDocsSummary: clampStr(data.missingDocsSummary, VALIDATION_LIMITS.tenderMissingDocsMax),
      draftCoverLetter: clampStr(data.draftCoverLetter, VALIDATION_LIMITS.tenderDraftBodyMax),
      draftMethodology: clampStr(data.draftMethodology, VALIDATION_LIMITS.tenderDraftBodyMax),
      draftPricingNotes: clampStr(data.draftPricingNotes, VALIDATION_LIMITS.tenderDraftPricingMax),
      reminderEnabled: Boolean(data.reminderEnabled),
      reminderLeadDays: Math.min(30, Math.max(1, Math.round(Number(data.reminderLeadDays) || 7))),
    };

    if (existingId) {
      await db
        .update(tenderOpportunities)
        .set({ ...mutableFields, updatedAt: new Date() })
        .where(and(eq(tenderOpportunities.id, id), eq(tenderOpportunities.companyId, cid), eq(tenderOpportunities.ownerId, uid)));
    } else {
      const rawPortalUrl = clampStr(
        data.portalUrl || 'https://www.etenders.gov.za/',
        VALIDATION_LIMITS.tenderPortalUrlMax,
      );
      const safePortalUrl = /^https?:\/\//i.test(rawPortalUrl)
        ? rawPortalUrl
        : 'https://www.etenders.gov.za/';

      await db.insert(tenderOpportunities).values({
        id,
        companyId: cid,
        ownerId: uid,
        ocid: clampStr(data.ocid, VALIDATION_LIMITS.tenderOcidMax),
        referenceCode: clampStr(data.referenceCode || 'TND-CUSTOM', VALIDATION_LIMITS.tenderRefMax),
        title: clampStr(data.title, VALIDATION_LIMITS.tenderTitleMax),
        procuringEntity: clampStr(
          data.procuringEntity || 'Public Sector Entity',
          VALIDATION_LIMITS.tenderEntityMax,
        ),
        province: clampStr(data.province || 'National', VALIDATION_LIMITS.tenderProvinceMax),
        category: clampStr(data.category || 'works', VALIDATION_LIMITS.tenderCategoryMax),
        closingDate: clampStr(data.closingDate, VALIDATION_LIMITS.dateMax),
        estimatedValue: Math.max(0, Number(data.estimatedValue) || 0),
        currency: clampStr(data.currency || 'ZAR', VALIDATION_LIMITS.tenderCurrencyMax),
        portalUrl: safePortalUrl,
        ...mutableFields,
      });
    }
    return id;
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL saveTenderOpportunity failed', error);
  }
}

export async function updateTenderWorkflowAndReminderSql(
  uid: string,
  companyId: string,
  tenderId: string,
  workflowStatus: TenderWorkflowStatus,
  reminderEnabled: boolean,
  reminderLeadDays: number,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    await db
      .update(tenderOpportunities)
      .set({
        workflowStatus,
        reminderEnabled: Boolean(reminderEnabled),
        reminderLeadDays: Math.min(30, Math.max(1, Math.round(Number(reminderLeadDays) || 7))),
        updatedAt: new Date(),
      })
      .where(and(eq(tenderOpportunities.id, sanitizeId(tenderId)), eq(tenderOpportunities.companyId, cid), eq(tenderOpportunities.ownerId, uid)));
  } catch (error) {
    rethrowDomainError(error);
    dbError('SQL updateTenderWorkflowAndReminder failed', error);
  }
}

export async function deleteSubdocSql(
  uid: string,
  companyId: string,
  collectionName: string,
  id: string,
): Promise<void> {
  try {
    const cid = sanitizeId(companyId);
    await assertCompanyOwnership(cid, uid);
    const docId = sanitizeId(id);

    const tableMap = {
      clients,
      leads,
      projects,
      estimates,
      subcontractors,
      subcontractorDocs,
      dispatches,
      dailyLogs,
      tenderProfiles,
      tenderDocs,
      tenderOpportunities,
      companyDirectors,
    } as const;

    const table = tableMap[collectionName as keyof typeof tableMap];
    if (!table) {
      throw new Error('Invalid resource collection.');
    }

    await db
      .delete(table)
      .where(and(eq(table.id, docId), eq(table.companyId, cid), eq(table.ownerId, uid)));
  } catch (error) {
    if (error instanceof Error && (error.message.includes('Workspace') || error.message.includes('Invalid'))) {
      throw error;
    }
    dbError('SQL deleteSubdoc failed', error);
  }
}
