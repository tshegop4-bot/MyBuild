import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  BusinessPlan,
  clampStr,
  ClientAccount,
  Company,
  CompanyBrandTheme,
  CompanyDirector,
  ConstructionProject,
  EstimateBid,
  ExpensePaymentStatus,
  FieldLog,
  LeadDeal,
  MILESTONE_PHASE_META,
  MilestonePhase,
  MilestoneStatus,
  PlanTier,
  ProjectBudget,
  ProjectExpense,
  ProjectMilestone,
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
} from '../types/crm';
import { normalizeCompanyTheme } from '../lib/companyTheme';
import { clampUtf8, resolveComplianceMimeType } from '../lib/documentUtils';

export const COVER_COMMERCIAL = '/src/assets/images/project_commercial_complex_1797249779326.jpg';
export const COVER_INDUSTRIAL = '/src/assets/images/project_industrial_hub_1797249778775.jpg';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function requireCurrentUser(): User {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required before performing this operation.');
  }
  return user;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function mapDoc<T>(raw: Record<string, unknown>, id: string): T {
  return {
    ...raw,
    id,
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
  } as T;
}

export async function ensureUserAndDefaultCompany(
  user: User,
  initialCompany?: {
    name?: string;
    licenseNumber?: string;
    region?: string;
  },
): Promise<{
  profile: UserProfile;
  companies: Company[];
  activeCompany: Company;
}> {
  const uid = sanitizeId(user.uid);
  const userPath = `users/${uid}`;
  const displayName = clampStr(
    user.displayName || 'Project Principal',
    VALIDATION_LIMITS.displayNameMax,
  );
  const email = clampStr(user.email || `${uid}@users.local`, VALIDATION_LIMITS.emailMax);
  const photoURL = clampStr(user.photoURL || '', 500);

  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);

    let activeCompanyId = '';
    let userCreatedAt: unknown = null;

    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName,
        email,
        photoURL,
        role: 'owner',
        activeCompanyId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = userSnap.data() as Record<string, unknown>;
      activeCompanyId = typeof existingData.activeCompanyId === 'string' ? existingData.activeCompanyId : '';
      userCreatedAt = existingData.createdAt;
      await updateDoc(userRef, {
        displayName,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    }

    const companiesCol = collection(db, 'companies');
    const q = query(
      companiesCol,
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(20),
    );
    const compSnap = await getDocs(q);
    let userCompanies: Company[] = compSnap.docs.map((d) =>
      mapDoc<Company>(d.data() as Record<string, unknown>, d.id),
    );

    if (userCompanies.length === 0) {
      const defaultCompanyId = sanitizeId(`comp_${uid}`);
      const customName = initialCompany?.name ? clampStr(initialCompany.name, VALIDATION_LIMITS.companyNameMax) : '';
      const defaultName =
        customName.length >= 2
          ? customName
          : user.displayName
            ? `${clampStr(user.displayName.split(' ')[0], 40)} Construction Group`
            : 'Apex Builders Group';
      const defaultLicense = clampStr(
        initialCompany?.licenseNumber || 'CIDB-409281-GB',
        VALIDATION_LIMITS.licenseMax,
      );
      const defaultRegion = clampStr(
        initialCompany?.region || 'Gauteng Corridor',
        VALIDATION_LIMITS.regionMax,
      );
      const batch = writeBatch(db);
      const compRef = doc(db, 'companies', defaultCompanyId);
      batch.set(compRef, {
        id: defaultCompanyId,
        ownerId: uid,
        name: clampStr(defaultName, VALIDATION_LIMITS.companyNameMax),
        licenseNumber: defaultLicense,
        region: defaultRegion,
        planTier: 'Operations',
        annualRevenueTarget: 18500000,
        seededDemo: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(userRef, {
        activeCompanyId: defaultCompanyId,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const nowIso = new Date().toISOString();
      const createdCompany: Company = {
        id: defaultCompanyId,
        ownerId: uid,
        name: clampStr(defaultName, VALIDATION_LIMITS.companyNameMax),
        licenseNumber: defaultLicense,
        region: defaultRegion,
        planTier: 'Operations',
        annualRevenueTarget: 18500000,
        seededDemo: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      userCompanies = [createdCompany];
      activeCompanyId = defaultCompanyId;
    }

    const activeCompany =
      userCompanies.find((c) => c.id === activeCompanyId) || userCompanies[0];

    if (activeCompany.id !== activeCompanyId) {
      await updateDoc(userRef, {
        activeCompanyId: activeCompany.id,
        updatedAt: serverTimestamp(),
      });
    }

    const nowIso = new Date().toISOString();
    return {
      profile: {
        uid,
        displayName,
        email,
        photoURL,
        role: 'owner',
        activeCompanyId: activeCompany.id,
        createdAt: userCreatedAt ? toIsoString(userCreatedAt) : nowIso,
        updatedAt: nowIso,
      },
      companies: userCompanies,
      activeCompany,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function createCompanyWorkspace(input: {
  name: string;
  licenseNumber: string;
  region: string;
  planTier: PlanTier;
  annualRevenueTarget: number;
}): Promise<Company> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const companyId = makeDocId('comp');
  const path = `companies/${companyId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'companies', companyId), {
      id: companyId,
      ownerId: uid,
      name: clampStr(input.name, VALIDATION_LIMITS.companyNameMax),
      licenseNumber: clampStr(input.licenseNumber, VALIDATION_LIMITS.licenseMax),
      region: clampStr(input.region, VALIDATION_LIMITS.regionMax),
      planTier: input.planTier,
      annualRevenueTarget: Math.max(0, Number(input.annualRevenueTarget) || 0),
      seededDemo: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'users', uid), {
      activeCompanyId: companyId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const nowIso = new Date().toISOString();
    return {
      id: companyId,
      ownerId: uid,
      name: clampStr(input.name, VALIDATION_LIMITS.companyNameMax),
      licenseNumber: clampStr(input.licenseNumber, VALIDATION_LIMITS.licenseMax),
      region: clampStr(input.region, VALIDATION_LIMITS.regionMax),
      planTier: input.planTier,
      annualRevenueTarget: Math.max(0, Number(input.annualRevenueTarget) || 0),
      seededDemo: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function switchActiveCompany(companyId: string): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeCompanyId: cid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCompanySettings(
  companyId: string,
  input: {
    name: string;
    licenseNumber: string;
    region: string;
    annualRevenueTarget: number;
  },
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const path = `companies/${cid}`;
  try {
    await updateDoc(doc(db, 'companies', cid), {
      name: clampStr(input.name, VALIDATION_LIMITS.companyNameMax),
      licenseNumber: clampStr(input.licenseNumber, VALIDATION_LIMITS.licenseMax),
      region: clampStr(input.region, VALIDATION_LIMITS.regionMax),
      annualRevenueTarget: Math.max(0, Number(input.annualRevenueTarget) || 0),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCompanyPlanTier(companyId: string, planTier: PlanTier): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const path = `companies/${cid}`;
  try {
    await updateDoc(doc(db, 'companies', cid), {
      planTier,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCompanyBrandTheme(
  companyId: string,
  brandTheme: CompanyBrandTheme,
): Promise<CompanyBrandTheme> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const path = `companies/${cid}`;
  const cleanTheme = normalizeCompanyTheme(brandTheme);
  try {
    await updateDoc(doc(db, 'companies', cid), {
      brandTheme: cleanTheme,
      updatedAt: serverTimestamp(),
    });
    return cleanTheme;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface WorkspaceDataset {
  clients: ClientAccount[];
  leads: LeadDeal[];
  projects: ConstructionProject[];
  estimates: EstimateBid[];
  subcontractors: Subcontractor[];
  subcontractorDocs: SubcontractorDocument[];
  dispatches: SubcontractorDispatch[];
  dailyLogs: FieldLog[];
  tenderProfiles: TenderComplianceProfile[];
  tenderDocs: TenderVaultDocument[];
  tenderOpportunities: TenderOpportunity[];
  companyDirectors: CompanyDirector[];
  businessPlans: BusinessPlan[];
  projectMilestones: ProjectMilestone[];
  projectExpenses: ProjectExpense[];
  projectBudgets: ProjectBudget[];
}

async function listSubcollection<T>(
  companyId: string,
  uid: string,
  subName: string,
  maxItems = 100,
): Promise<T[]> {
  const path = `companies/${companyId}/${subName}`;
  try {
    const q = query(
      collection(db, 'companies', companyId, subName),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(maxItems),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDoc<T>(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadWorkspaceDataset(companyId: string): Promise<WorkspaceDataset> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const cacheKey = `buildnbloom_offline_dataset_${cid}`;
  const legacyKey = `frameline_offline_dataset_${cid}`;

  try {
    const [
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
      businessPlans,
      projectMilestones,
      projectExpenses,
      projectBudgets,
    ] = await Promise.all([
      listSubcollection<ClientAccount>(cid, uid, 'clients', 100),
      listSubcollection<LeadDeal>(cid, uid, 'leads', 100),
      listSubcollection<ConstructionProject>(cid, uid, 'projects', 100),
      listSubcollection<EstimateBid>(cid, uid, 'estimates', 100),
      listSubcollection<Subcontractor>(cid, uid, 'subcontractors', 100),
      listSubcollection<SubcontractorDocument>(cid, uid, 'subcontractorDocs', 100),
      listSubcollection<SubcontractorDispatch>(cid, uid, 'dispatches', 100),
      listSubcollection<FieldLog>(cid, uid, 'dailyLogs', 100),
      listSubcollection<TenderComplianceProfile>(cid, uid, 'tenderProfiles', 20),
      listSubcollection<TenderVaultDocument>(cid, uid, 'tenderDocs', 100),
      listSubcollection<TenderOpportunity>(cid, uid, 'tenderOpportunities', 100),
      listSubcollection<CompanyDirector>(cid, uid, 'companyDirectors', 50),
      listSubcollection<BusinessPlan>(cid, uid, 'businessPlans', 30),
      listSubcollection<ProjectMilestone>(cid, uid, 'projectMilestones', 250),
      listSubcollection<ProjectExpense>(cid, uid, 'projectExpenses', 300),
      listSubcollection<ProjectBudget>(cid, uid, 'projectBudgets', 100),
    ]);

    const dataset: WorkspaceDataset = {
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
      businessPlans,
      projectMilestones,
      projectExpenses,
      projectBudgets,
    };

    try {
      localStorage.setItem(cacheKey, JSON.stringify(dataset));
    } catch {
      // Ignore storage quota errors
    }

    return dataset;
  } catch (err) {
    const isNetworkError =
      (typeof navigator !== 'undefined' && !navigator.onLine) ||
      (err instanceof Error && err.message.toLowerCase().includes('offline'));
    if (isNetworkError) {
      try {
        const cached = localStorage.getItem(cacheKey) || localStorage.getItem(legacyKey);
        if (cached) {
          return JSON.parse(cached) as WorkspaceDataset;
        }
      } catch {
        // Ignore parse errors
      }
    }
    throw err;
  }
}

export async function seedSampleDataset(companyId: string): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const path = `companies/${cid}`;

  try {
    const compRef = doc(db, 'companies', cid);
    const compSnap = await getDoc(compRef);
    if (!compSnap.exists()) {
      throw new Error('Workspace not found or access denied.');
    }
    if (compSnap.data().seededDemo === true) return;

    const batch = writeBatch(db);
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

    batch.set(doc(db, 'companies', cid, 'clients', client1Id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', cid, 'clients', client2Id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'companies', cid, 'projects', proj1Id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', cid, 'projects', proj2Id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'companies', cid, 'leads', lead1Id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', cid, 'leads', lead2Id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', cid, 'leads', lead3Id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'companies', cid, 'estimates', estId), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'companies', cid, 'subcontractors', subId), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'companies', cid, 'dailyLogs', logId), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(compRef, {
      seededDemo: true,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveClient(
  companyId: string,
  data: Omit<ClientAccount, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('cli');
  const path = `companies/${cid}/clients/${id}`;
  const payload = {
    organizationName: clampStr(data.organizationName, VALIDATION_LIMITS.orgNameMax),
    primaryContact: clampStr(data.primaryContact, VALIDATION_LIMITS.displayNameMax),
    email: clampStr(data.email, VALIDATION_LIMITS.emailMax),
    phone: clampStr(data.phone, VALIDATION_LIMITS.phoneMax),
    billingAddress: clampStr(data.billingAddress, VALIDATION_LIMITS.addressMax),
    sector: data.sector,
    status: data.status,
  };
  try {
    const ref = doc(db, 'companies', cid, 'clients', id);
    if (existingId) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSubdoc(
  companyId: string,
  collectionName: string,
  id: string,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const col = sanitizeId(collectionName);
  const docId = sanitizeId(id);
  const path = `companies/${cid}/${col}/${docId}`;
  try {
    await deleteDoc(doc(db, 'companies', cid, col, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveLead(
  companyId: string,
  data: Omit<LeadDeal, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('lead');
  const path = `companies/${cid}/leads/${id}`;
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
  try {
    const ref = doc(db, 'companies', cid, 'leads', id);
    if (existingId) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateLeadStage(
  companyId: string,
  leadId: string,
  stage: LeadDeal['stage'],
  probability: number,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(leadId);
  const path = `companies/${cid}/leads/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'leads', id), {
      stage,
      probability: Math.min(100, Math.max(0, Math.round(probability))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveProject(
  companyId: string,
  data: Omit<ConstructionProject, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('prj');
  const path = `companies/${cid}/projects/${id}`;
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
  try {
    const ref = doc(db, 'companies', cid, 'projects', id);
    if (existingId) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function syncProjectProgressFromMilestones(
  companyId: string,
  projectId: string,
  averageProgressPct: number,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const pid = sanitizeId(projectId);
  const path = `companies/${cid}/projects/${pid}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'projects', pid), {
      progressPct: Math.min(100, Math.max(0, Math.round(Number(averageProgressPct) || 0))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveProjectMilestone(
  companyId: string,
  data: Omit<ProjectMilestone, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('mls');
  const projectId = sanitizeId(data.projectId);
  const path = `companies/${cid}/projectMilestones/${id}`;

  const progressPct = Math.min(100, Math.max(0, Math.round(Number(data.progressPct) || 0)));
  const sequenceOrder = Math.min(100, Math.max(0, Math.round(Number(data.sequenceOrder) || 0)));
  const title = clampStr(
    data.title || MILESTONE_PHASE_META[data.phase]?.label || 'Construction Phase',
    VALIDATION_LIMITS.titleMax,
  );
  const projectName = clampStr(data.projectName || 'Project', VALIDATION_LIMITS.titleMax);

  const mutablePayload = {
    projectName: projectName.length >= 2 ? projectName : 'Project',
    phase: data.phase,
    title: title.length >= 2 ? title : 'Construction Phase',
    sequenceOrder,
    status: data.status,
    progressPct,
    dueDate: clampStr(data.dueDate, VALIDATION_LIMITS.dateMax),
    assignee: clampStr(data.assignee, VALIDATION_LIMITS.displayNameMax),
    notes: clampStr(data.notes, VALIDATION_LIMITS.milestoneNotesMax),
  };

  try {
    const ref = doc(db, 'companies', cid, 'projectMilestones', id);
    if (existingId) {
      await updateDoc(ref, { ...mutablePayload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        projectId,
        ...mutablePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateProjectMilestoneProgress(
  companyId: string,
  milestoneId: string,
  progressPct: number,
  status: MilestoneStatus,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(milestoneId);
  const path = `companies/${cid}/projectMilestones/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'projectMilestones', id), {
      progressPct: Math.min(100, Math.max(0, Math.round(Number(progressPct) || 0))),
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const STANDARD_PHASE_TEMPLATE: Array<{
  phase: MilestonePhase;
  title: string;
  weightFraction: number;
  notes: string;
}> = [
  {
    phase: 'planning',
    title: 'Planning & Design',
    weightFraction: 0.08,
    notes: 'Concept design, architectural drawings, engineering scope, and baseline budget.',
  },
  {
    phase: 'permitting',
    title: 'Permitting & Municipal Approvals',
    weightFraction: 0.16,
    notes: 'Building plans submission, municipal zoning clearance, and site permits.',
  },
  {
    phase: 'site-prep',
    title: 'Site Prep & Excavation',
    weightFraction: 0.26,
    notes: 'Site establishment, hoarding, earthworks, trenching, and surveying.',
  },
  {
    phase: 'foundation',
    title: 'Foundation & Concrete Slab',
    weightFraction: 0.38,
    notes: 'Footings, rebar inspection, concrete pour, curing, and waterproof membrane.',
  },
  {
    phase: 'framing',
    title: 'Framing & Superstructure',
    weightFraction: 0.54,
    notes: 'Primary structural framing, columns, trusses, and deck installation.',
  },
  {
    phase: 'mep-rough-in',
    title: 'MEP Rough-In',
    weightFraction: 0.68,
    notes: 'Mechanical, electrical, plumbing, and fire-protection first-fix routing.',
  },
  {
    phase: 'exterior',
    title: 'Exterior Envelope & Roofing',
    weightFraction: 0.8,
    notes: 'Roof sheeting, cladding, glazing, waterproofing, and external doors.',
  },
  {
    phase: 'finishing',
    title: 'Interior Finishing & Fit-Out',
    weightFraction: 0.92,
    notes: 'Drywall, plastering, flooring, cabinetry, painting, and final MEP fixtures.',
  },
  {
    phase: 'handover',
    title: 'Final Inspection & Handover',
    weightFraction: 1.0,
    notes: 'Snag list closeout, occupancy certificate, and client sign-off.',
  },
];

function computeSpacedDate(startIso: string, endIso: string, fraction: number): string {
  const start = /^\d{4}-\d{2}-\d{2}/.test(startIso)
    ? new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime()
    : Date.now();
  const fallbackEnd = start + 180 * 86_400_000;
  const parsedEnd = /^\d{4}-\d{2}-\d{2}/.test(endIso)
    ? new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime()
    : fallbackEnd;
  const end = parsedEnd > start ? parsedEnd : fallbackEnd;
  const target = new Date(start + (end - start) * Math.min(1, Math.max(0.05, fraction)));
  return target.toISOString().slice(0, 10);
}

export async function seedStandardProjectMilestones(
  companyId: string,
  project: Pick<ConstructionProject, 'id' | 'name' | 'startDate' | 'targetEndDate' | 'superintendent'>,
): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const pid = sanitizeId(project.id);
  const path = `companies/${cid}/projectMilestones`;
  try {
    const batch = writeBatch(db);
    STANDARD_PHASE_TEMPLATE.forEach((tpl, idx) => {
      const id = makeDocId(`mls${idx + 1}`);
      const dueDate = computeSpacedDate(project.startDate, project.targetEndDate, tpl.weightFraction);
      batch.set(doc(db, 'companies', cid, 'projectMilestones', id), {
        id,
        companyId: cid,
        ownerId: uid,
        projectId: pid,
        projectName: clampStr(project.name, VALIDATION_LIMITS.titleMax),
        phase: tpl.phase,
        title: clampStr(tpl.title, VALIDATION_LIMITS.titleMax),
        sequenceOrder: idx + 1,
        status: 'not-started' as MilestoneStatus,
        progressPct: 0,
        dueDate,
        assignee: clampStr(project.superintendent || '', VALIDATION_LIMITS.displayNameMax),
        notes: clampStr(tpl.notes, VALIDATION_LIMITS.milestoneNotesMax),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveEstimate(
  companyId: string,
  data: Omit<EstimateBid, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('est');
  const path = `companies/${cid}/estimates/${id}`;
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
  try {
    const ref = doc(db, 'companies', cid, 'estimates', id);
    if (existingId) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateEstimateStatus(
  companyId: string,
  estimateId: string,
  status: EstimateBid['status'],
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(estimateId);
  const path = `companies/${cid}/estimates/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'estimates', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveSubcontractor(
  companyId: string,
  data: Omit<Subcontractor, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('sub');
  const path = `companies/${cid}/subcontractors/${id}`;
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
  try {
    const ref = doc(db, 'companies', cid, 'subcontractors', id);
    if (existingId) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function saveFieldLog(
  companyId: string,
  data: Omit<FieldLog, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('log');
  const projectId = sanitizeId(data.projectId);
  const path = `companies/${cid}/dailyLogs/${id}`;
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
  try {
    const ref = doc(db, 'companies', cid, 'dailyLogs', id);
    if (existingId) {
      const { projectId: _immutableProjectId, ...updatablePayload } = payload;
      await updateDoc(ref, { ...updatablePayload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateFieldLogStatus(
  companyId: string,
  logId: string,
  status: FieldLog['status'],
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(logId);
  const path = `companies/${cid}/dailyLogs/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'dailyLogs', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveSubcontractorDoc(
  companyId: string,
  data: Omit<SubcontractorDocument, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  syncParentCoi: boolean,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = makeDocId('sdoc');
  const subId = sanitizeId(data.subcontractorId);
  const path = `companies/${cid}/subcontractorDocs/${id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'companies', cid, 'subcontractorDocs', id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (syncParentCoi) {
      const mappedCoi =
        data.complianceStatus === 'verified'
          ? 'verified'
          : data.complianceStatus === 'expired'
            ? 'expired'
            : 'expiring';
      batch.update(doc(db, 'companies', cid, 'subcontractors', subId), {
        coiStatus: mappedCoi,
        insuranceExpiry: clampStr(data.expirationDate, VALIDATION_LIMITS.dateMax),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSubcontractorDocStatus(
  companyId: string,
  docId: string,
  subcontractorId: string,
  complianceStatus: SubcontractorDocument['complianceStatus'],
  expirationDate: string,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(docId);
  const subId = sanitizeId(subcontractorId);
  const exp = clampStr(expirationDate, VALIDATION_LIMITS.dateMax);
  const path = `companies/${cid}/subcontractorDocs/${id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'companies', cid, 'subcontractorDocs', id), {
      complianceStatus,
      expirationDate: exp,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'companies', cid, 'subcontractors', subId), {
      coiStatus:
        complianceStatus === 'verified'
          ? 'verified'
          : complianceStatus === 'expired'
            ? 'expired'
            : 'expiring',
      insuranceExpiry: exp,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveDispatch(
  companyId: string,
  data: Omit<SubcontractorDispatch, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<void> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('dsp');
  const subcontractorId = sanitizeId(data.subcontractorId);
  const projectId = sanitizeId(data.projectId);
  const path = `companies/${cid}/dispatches/${id}`;
  const payload = {
    subcontractorName: clampStr(data.subcontractorName, VALIDATION_LIMITS.orgNameMax),
    trade: data.trade,
    projectName: clampStr(data.projectName, VALIDATION_LIMITS.titleMax),
    scopeTask: clampStr(data.scopeTask, VALIDATION_LIMITS.scopeTaskMax),
    shiftDate: clampStr(data.shiftDate, VALIDATION_LIMITS.dateMax),
    endDate: clampStr(data.endDate, VALIDATION_LIMITS.dateMax),
    crewSize: Math.max(1, Math.round(Number(data.crewSize) || 1)),
    dispatchStatus: data.dispatchStatus,
    notes: clampStr(data.notes, VALIDATION_LIMITS.dispatchNotesMax),
  };
  try {
    const ref = doc(db, 'companies', cid, 'dispatches', id);
    if (existingId) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        subcontractorId,
        projectId,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateDispatchStatus(
  companyId: string,
  dispatchId: string,
  dispatchStatus: SubcontractorDispatch['dispatchStatus'],
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(dispatchId);
  const path = `companies/${cid}/dispatches/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'dispatches', id), {
      dispatchStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveTenderProfile(
  companyId: string,
  data: Partial<Omit<TenderComplianceProfile, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
  existingId?: string,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : sanitizeId(`tprof_${cid}`);
  const path = `companies/${cid}/tenderProfiles/${id}`;
  try {
    const ref = doc(db, 'companies', cid, 'tenderProfiles', id);
    const snap = await getDoc(ref);
    const existingRow = snap.exists() ? (snap.data() as Record<string, unknown>) : null;

    const pickStr = (incoming: string | undefined, fallbackKey: string, max: number, def = '') =>
      clampUtf8(
        incoming !== undefined
          ? incoming
          : typeof existingRow?.[fallbackKey] === 'string'
            ? (existingRow[fallbackKey] as string)
            : def,
        max,
      );

    const payload = {
      csdNumber: pickStr(data.csdNumber, 'csdNumber', VALIDATION_LIMITS.tenderCsdMax),
      csdStatus:
        data.csdStatus ??
        (existingRow?.csdStatus as TenderComplianceProfile['csdStatus']) ??
        'Compliant',
      bbbeeLevel: Math.min(
        8,
        Math.max(1, Math.round(Number(data.bbbeeLevel ?? existingRow?.bbbeeLevel ?? 4) || 4)),
      ),
      cidbGrade: pickStr(data.cidbGrade, 'cidbGrade', VALIDATION_LIMITS.tenderCidbMax),
      cidbCrsNumber: pickStr(data.cidbCrsNumber, 'cidbCrsNumber', VALIDATION_LIMITS.tenderCsdMax),
      cipcRegistrationNumber: pickStr(
        data.cipcRegistrationNumber,
        'cipcRegistrationNumber',
        VALIDATION_LIMITS.licenseMax,
      ),
      sarsTaxNumber: pickStr(data.sarsTaxNumber, 'sarsTaxNumber', VALIDATION_LIMITS.tenderCsdMax),
      taxClearancePin: pickStr(data.taxClearancePin, 'taxClearancePin', VALIDATION_LIMITS.tenderCsdMax),
      taxClearanceExpiry: pickStr(data.taxClearanceExpiry, 'taxClearanceExpiry', VALIDATION_LIMITS.dateMax),
      uifReferenceNumber: pickStr(
        data.uifReferenceNumber,
        'uifReferenceNumber',
        VALIDATION_LIMITS.licenseMax,
      ),
      coidaNumber: pickStr(data.coidaNumber, 'coidaNumber', VALIDATION_LIMITS.licenseMax),
      physicalAddress: pickStr(data.physicalAddress, 'physicalAddress', VALIDATION_LIMITS.addressMax),
      contactPhone: pickStr(data.contactPhone, 'contactPhone', VALIDATION_LIMITS.phoneMax),
      primaryProvince: pickStr(
        data.primaryProvince,
        'primaryProvince',
        VALIDATION_LIMITS.tenderProvinceMax,
        'Gauteng',
      ),
      coreCapabilities: pickStr(
        data.coreCapabilities,
        'coreCapabilities',
        VALIDATION_LIMITS.tenderCapabilitiesMax,
      ),
      alertEmail: pickStr(data.alertEmail, 'alertEmail', VALIDATION_LIMITS.emailMax),
    };

    if (snap.exists()) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCompanyDirector(
  companyId: string,
  data: Omit<CompanyDirector, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('dir');
  const path = `companies/${cid}/companyDirectors/${id}`;
  const fullName = clampUtf8(data.fullName || '', VALIDATION_LIMITS.displayNameMax);
  if (fullName.length < 2) {
    throw new Error('Director full name must be at least 2 characters.');
  }
  const payload = {
    fullName,
    idNumber: clampUtf8(data.idNumber || '', VALIDATION_LIMITS.directorIdMax),
    roleTitle: clampUtf8(data.roleTitle || 'Director', VALIDATION_LIMITS.directorRoleMax),
    shareholdingPct: Math.min(100, Math.max(0, Number(data.shareholdingPct) || 0)),
    email: clampUtf8(data.email || '', VALIDATION_LIMITS.emailMax),
    phone: clampUtf8(data.phone || '', VALIDATION_LIMITS.phoneMax),
    idVerified: Boolean(data.idVerified),
  };
  try {
    const ref = doc(db, 'companies', cid, 'companyDirectors', id);
    if (existingId) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function saveTenderVaultDoc(
  companyId: string,
  data: Omit<TenderVaultDocument, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = makeDocId('tdoc');
  const path = `companies/${cid}/tenderDocs/${id}`;
  const safeFileName = clampUtf8(data.fileName, VALIDATION_LIMITS.fileNameMax) || 'compliance-document.pdf';
  const safeMimeType = clampUtf8(
    resolveComplianceMimeType(safeFileName, data.mimeType),
    VALIDATION_LIMITS.mimeTypeMax,
  );
  try {
    await setDoc(doc(db, 'companies', cid, 'tenderDocs', id), {
      id,
      companyId: cid,
      ownerId: uid,
      docType: data.docType,
      fileName: safeFileName,
      fileSizeBytes: Math.max(0, Math.round(Number(data.fileSizeBytes) || 0)),
      mimeType: safeMimeType,
      registrationOrPin: clampUtf8(data.registrationOrPin, VALIDATION_LIMITS.licenseMax),
      issuer: clampUtf8(data.issuer || 'Issuing Authority', VALIDATION_LIMITS.tenderIssuerMax),
      expirationDate: clampUtf8(data.expirationDate, VALIDATION_LIMITS.dateMax),
      status: data.status,
      ocrNotes: clampUtf8(data.ocrNotes, VALIDATION_LIMITS.tenderOcrNotesMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTenderVaultDoc(
  companyId: string,
  docId: string,
  updates: Pick<TenderVaultDocument, 'status' | 'expirationDate' | 'registrationOrPin' | 'ocrNotes'>,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(docId);
  const path = `companies/${cid}/tenderDocs/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'tenderDocs', id), {
      status: updates.status,
      expirationDate: clampUtf8(updates.expirationDate, VALIDATION_LIMITS.dateMax),
      registrationOrPin: clampUtf8(updates.registrationOrPin, VALIDATION_LIMITS.licenseMax),
      ocrNotes: clampUtf8(updates.ocrNotes, VALIDATION_LIMITS.tenderOcrNotesMax),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveTenderOpportunity(
  companyId: string,
  data: Omit<TenderOpportunity, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('tnd');
  const path = `companies/${cid}/tenderOpportunities/${id}`;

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
    draftCoverLetter: clampUtf8(data.draftCoverLetter, VALIDATION_LIMITS.tenderDraftBodyMax),
    draftMethodology: clampUtf8(data.draftMethodology, VALIDATION_LIMITS.tenderDraftBodyMax),
    draftPricingNotes: clampUtf8(data.draftPricingNotes, VALIDATION_LIMITS.tenderDraftPricingMax),
    reminderEnabled: Boolean(data.reminderEnabled),
    reminderLeadDays: Math.min(30, Math.max(1, Math.round(Number(data.reminderLeadDays) || 7))),
    enquiryContactName: clampUtf8(data.enquiryContactName || '', VALIDATION_LIMITS.tenderEnquiryNameMax),
    enquiryContactEmail: clampUtf8(data.enquiryContactEmail || '', VALIDATION_LIMITS.emailMax),
    enquiryContactPhone: clampUtf8(data.enquiryContactPhone || '', VALIDATION_LIMITS.phoneMax),
    briefingSession: Boolean(data.briefingSession),
    briefingSessionDate: data.briefingSession
      ? clampUtf8(data.briefingSessionDate || '', VALIDATION_LIMITS.dateMax)
      : '',
  };

  try {
    const ref = doc(db, 'companies', cid, 'tenderOpportunities', id);
    if (existingId) {
      await updateDoc(ref, { ...mutableFields, updatedAt: serverTimestamp() });
    } else {
      const rawPortalUrl = clampStr(
        data.portalUrl || 'https://www.etenders.gov.za/',
        VALIDATION_LIMITS.tenderPortalUrlMax,
      );
      const safePortalUrl = /^https?:\/\//i.test(rawPortalUrl)
        ? rawPortalUrl
        : 'https://www.etenders.gov.za/';

      await setDoc(ref, {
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateTenderWorkflowAndReminder(
  companyId: string,
  tenderId: string,
  workflowStatus: TenderWorkflowStatus,
  reminderEnabled: boolean,
  reminderLeadDays: number,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(tenderId);
  const path = `companies/${cid}/tenderOpportunities/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'tenderOpportunities', id), {
      workflowStatus,
      reminderEnabled: Boolean(reminderEnabled),
      reminderLeadDays: Math.min(30, Math.max(1, Math.round(Number(reminderLeadDays) || 7))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTenderEnquiryAndBriefing(
  companyId: string,
  tenderId: string,
  details: {
    enquiryContactName: string;
    enquiryContactEmail: string;
    enquiryContactPhone: string;
    briefingSession: boolean;
    briefingSessionDate: string;
  },
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(tenderId);
  const path = `companies/${cid}/tenderOpportunities/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'tenderOpportunities', id), {
      enquiryContactName: clampUtf8(details.enquiryContactName || '', VALIDATION_LIMITS.tenderEnquiryNameMax),
      enquiryContactEmail: clampUtf8(details.enquiryContactEmail || '', VALIDATION_LIMITS.emailMax),
      enquiryContactPhone: clampUtf8(details.enquiryContactPhone || '', VALIDATION_LIMITS.phoneMax),
      briefingSession: Boolean(details.briefingSession),
      briefingSessionDate: details.briefingSession
        ? clampUtf8(details.briefingSessionDate || '', VALIDATION_LIMITS.dateMax)
        : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveBusinessPlan(
  companyId: string,
  data: Omit<BusinessPlan, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('bpl');
  const path = `companies/${cid}/businessPlans/${id}`;

  const clampNum = (v: unknown, min = 0, max?: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    const low = Math.max(min, n);
    return max !== undefined ? Math.min(max, low) : low;
  };

  const title = clampUtf8(data.title || 'Strategic Business Plan', VALIDATION_LIMITS.titleMax);
  const safeTitle = title.length >= 2 ? title : 'Strategic Business Plan';
  const targetYear = clampUtf8(
    data.targetYear || String(new Date().getFullYear()),
    VALIDATION_LIMITS.bpTargetYearMax,
  );
  const safeYear = targetYear.length >= 4 ? targetYear : String(new Date().getFullYear());

  const mutableFields = {
    title: safeTitle,
    planType: data.planType,
    status: data.status,
    planningHorizon: data.planningHorizon,
    targetYear: safeYear,
    executiveSummary: clampUtf8(data.executiveSummary, VALIDATION_LIMITS.bpNarrativeMax),
    companyOverview: clampUtf8(data.companyOverview, VALIDATION_LIMITS.bpNarrativeMax),
    marketAnalysis: clampUtf8(data.marketAnalysis, VALIDATION_LIMITS.bpNarrativeMax),
    servicesAndCompetitiveEdge: clampUtf8(
      data.servicesAndCompetitiveEdge,
      VALIDATION_LIMITS.bpNarrativeMax,
    ),
    salesAndTenderStrategy: clampUtf8(
      data.salesAndTenderStrategy,
      VALIDATION_LIMITS.bpNarrativeMax,
    ),
    operationsAndDelivery: clampUtf8(
      data.operationsAndDelivery,
      VALIDATION_LIMITS.bpNarrativeMax,
    ),
    teamAndGovernance: clampUtf8(data.teamAndGovernance, VALIDATION_LIMITS.bpTeamRiskMax),
    riskAndCompliancePlan: clampUtf8(data.riskAndCompliancePlan, VALIDATION_LIMITS.bpTeamRiskMax),
    year1Revenue: clampNum(data.year1Revenue, 0),
    year2Revenue: clampNum(data.year2Revenue, 0),
    year3Revenue: clampNum(data.year3Revenue, 0),
    grossMarginPct: clampNum(data.grossMarginPct, 0, 100),
    monthlyFixedOverhead: clampNum(data.monthlyFixedOverhead, 0),
    startupOrCapexBudget: clampNum(data.startupOrCapexBudget, 0),
    fundingRequired: clampNum(data.fundingRequired, 0),
    workingCapitalMonths: clampNum(data.workingCapitalMonths, 0, 36),
    milestonesText: clampUtf8(data.milestonesText, VALIDATION_LIMITS.bpMilestonesMax),
  };

  try {
    const ref = doc(db, 'companies', cid, 'businessPlans', id);
    if (existingId) {
      await updateDoc(ref, { ...mutableFields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        ...mutableFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function syncProjectSpentToDate(
  companyId: string,
  projectId: string,
  actualSpendTotal: number,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const pid = sanitizeId(projectId);
  const path = `companies/${cid}/projects/${pid}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'projects', pid), {
      spentToDate: Math.max(0, Math.round(Number(actualSpendTotal) || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveProjectExpense(
  companyId: string,
  data: Omit<ProjectExpense, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const id = existingId ? sanitizeId(existingId) : makeDocId('exp');
  const projectId = sanitizeId(data.projectId);
  const path = `companies/${cid}/projectExpenses/${id}`;

  const clampNonNeg = (val: unknown) => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  };

  const description = clampStr(data.description || '', VALIDATION_LIMITS.titleMax);
  const safeDescription = description.length >= 2 ? description : 'Site Expense';
  const vendorName = clampStr(data.vendorName || '', VALIDATION_LIMITS.orgNameMax);
  const safeVendorName = vendorName.length >= 1 ? vendorName : 'Supplier';
  const projectName = clampStr(data.projectName || 'Project', VALIDATION_LIMITS.titleMax);
  const safeProjectName = projectName.length >= 2 ? projectName : 'Project';
  const subId = data.subcontractorId ? sanitizeId(data.subcontractorId) : '';

  const quantity = clampNonNeg(data.quantity);
  const unitCost = clampNonNeg(data.unitCost);
  const amount = clampNonNeg(data.amount);

  const mutableFields = {
    projectName: safeProjectName,
    category: data.category,
    description: safeDescription,
    vendorName: safeVendorName,
    subcontractorId: subId,
    invoiceNumber: clampStr(data.invoiceNumber || '', VALIDATION_LIMITS.invoiceNumberMax),
    expenseDate: clampStr(data.expenseDate || '', VALIDATION_LIMITS.dateMax),
    dueDate: clampStr(data.dueDate || '', VALIDATION_LIMITS.dateMax),
    quantity,
    unit: clampStr(data.unit || '', VALIDATION_LIMITS.expenseUnitMax),
    unitCost,
    amount,
    paymentStatus: data.paymentStatus,
    notes: clampStr(data.notes || '', VALIDATION_LIMITS.milestoneNotesMax),
    hasAttachment: Boolean(data.hasAttachment),
    invoiceFileName: clampStr(data.invoiceFileName || '', VALIDATION_LIMITS.fileNameMax),
    invoiceFileSizeBytes: Math.max(0, Math.round(Number(data.invoiceFileSizeBytes) || 0)),
    invoiceMimeType: clampStr(data.invoiceMimeType || '', VALIDATION_LIMITS.mimeTypeMax),
  };

  try {
    const ref = doc(db, 'companies', cid, 'projectExpenses', id);
    if (existingId) {
      await updateDoc(ref, { ...mutableFields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        projectId,
        ...mutableFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateProjectExpensePaymentStatus(
  companyId: string,
  expenseId: string,
  paymentStatus: ExpensePaymentStatus,
): Promise<void> {
  requireCurrentUser();
  const cid = sanitizeId(companyId);
  const id = sanitizeId(expenseId);
  const path = `companies/${cid}/projectExpenses/${id}`;
  try {
    await updateDoc(doc(db, 'companies', cid, 'projectExpenses', id), {
      paymentStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveProjectBudget(
  companyId: string,
  data: Omit<ProjectBudget, 'id' | 'companyId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<string> {
  const user = requireCurrentUser();
  const uid = sanitizeId(user.uid);
  const cid = sanitizeId(companyId);
  const projectId = sanitizeId(data.projectId);
  const id = projectId;
  const path = `companies/${cid}/projectBudgets/${id}`;

  const clampNonNeg = (val: unknown) => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  };

  const materialBudget = clampNonNeg(data.materialBudget);
  const subcontractorBudget = clampNonNeg(data.subcontractorBudget);
  const laborBudget = clampNonNeg(data.laborBudget);
  const equipmentBudget = clampNonNeg(data.equipmentBudget);
  const overheadBudget = clampNonNeg(data.overheadBudget);
  const contingencyPct = Math.min(50, Math.max(0, Number(data.contingencyPct) || 0));
  const subtotal =
    materialBudget + subcontractorBudget + laborBudget + equipmentBudget + overheadBudget;
  const totalEstimatedBudget = Math.round(subtotal * (1 + contingencyPct / 100));

  const projectName = clampStr(data.projectName || 'Project', VALIDATION_LIMITS.titleMax);
  const safeProjectName = projectName.length >= 2 ? projectName : 'Project';
  const sourceEstimateId = data.sourceEstimateId ? sanitizeId(data.sourceEstimateId) : '';

  const mutableFields = {
    projectName: safeProjectName,
    materialBudget,
    subcontractorBudget,
    laborBudget,
    equipmentBudget,
    overheadBudget,
    contingencyPct,
    totalEstimatedBudget,
    sourceEstimateId,
    sourceEstimateCode: clampStr(data.sourceEstimateCode || '', VALIDATION_LIMITS.codeMax),
    notes: clampStr(data.notes || '', VALIDATION_LIMITS.budgetNotesMax),
  };

  try {
    const ref = doc(db, 'companies', cid, 'projectBudgets', id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, { ...mutableFields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        id,
        companyId: cid,
        ownerId: uid,
        projectId,
        ...mutableFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
