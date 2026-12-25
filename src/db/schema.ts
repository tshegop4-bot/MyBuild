import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  displayName: text('display_name').notNull(),
  email: text('email').notNull(),
  photoURL: text('photo_url').notNull().default(''),
  role: text('role').notNull().default('owner'),
  activeCompanyId: text('active_company_id').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const companies = pgTable('companies', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  licenseNumber: text('license_number').notNull().default(''),
  region: text('region').notNull().default(''),
  planTier: text('plan_tier').notNull().default('Operations'),
  annualRevenueTarget: doublePrecision('annual_revenue_target').notNull().default(0),
  seededDemo: boolean('seeded_demo').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const clients = pgTable('clients', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  organizationName: text('organization_name').notNull(),
  primaryContact: text('primary_contact').notNull(),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  billingAddress: text('billing_address').notNull().default(''),
  sector: text('sector').notNull().default('Commercial'),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const leads = pgTable('leads', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  clientName: text('client_name').notNull(),
  contactEmail: text('contact_email').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default(''),
  projectType: text('project_type').notNull().default('Commercial'),
  stage: text('stage').notNull().default('inquiry'),
  estimatedValue: doublePrecision('estimated_value').notNull().default(0),
  probability: integer('probability').notNull().default(0),
  targetCloseDate: text('target_close_date').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  projectCode: text('project_code').notNull(),
  name: text('name').notNull(),
  clientName: text('client_name').notNull(),
  siteAddress: text('site_address').notNull(),
  status: text('status').notNull().default('precon'),
  contractValue: doublePrecision('contract_value').notNull().default(0),
  spentToDate: doublePrecision('spent_to_date').notNull().default(0),
  progressPct: integer('progress_pct').notNull().default(0),
  superintendent: text('superintendent').notNull().default(''),
  startDate: text('start_date').notNull().default(''),
  targetEndDate: text('target_end_date').notNull().default(''),
  coverImage: text('cover_image').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const estimates = pgTable('estimates', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  estimateCode: text('estimate_code').notNull(),
  title: text('title').notNull(),
  clientName: text('client_name').notNull(),
  status: text('status').notNull().default('draft'),
  laborCost: doublePrecision('labor_cost').notNull().default(0),
  materialCost: doublePrecision('material_cost').notNull().default(0),
  subCost: doublePrecision('sub_cost').notNull().default(0),
  overheadPct: doublePrecision('overhead_pct').notNull().default(0),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  validUntil: text('valid_until').notNull().default(''),
  scopeSummary: text('scope_summary').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subcontractors = pgTable('subcontractors', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  companyName: text('company_name').notNull(),
  trade: text('trade').notNull(),
  contactName: text('contact_name').notNull(),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  licenseNumber: text('license_number').notNull().default(''),
  insuranceExpiry: text('insurance_expiry').notNull().default(''),
  coiStatus: text('coi_status').notNull().default('verified'),
  rating: integer('rating').notNull().default(5),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subcontractorDocs = pgTable('subcontractor_docs', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  subcontractorId: text('subcontractor_id')
    .notNull()
    .references(() => subcontractors.id, { onDelete: 'cascade' }),
  subcontractorName: text('subcontractor_name').notNull(),
  docType: text('doc_type').notNull(),
  fileName: text('file_name').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  mimeType: text('mime_type').notNull().default('application/pdf'),
  policyNumber: text('policy_number').notNull().default(''),
  coverageLimit: doublePrecision('coverage_limit').notNull().default(0),
  expirationDate: text('expiration_date').notNull().default(''),
  complianceStatus: text('compliance_status').notNull().default('verified'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dispatches = pgTable('dispatches', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  subcontractorId: text('subcontractor_id')
    .notNull()
    .references(() => subcontractors.id, { onDelete: 'cascade' }),
  subcontractorName: text('subcontractor_name').notNull(),
  trade: text('trade').notNull(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  projectName: text('project_name').notNull(),
  scopeTask: text('scope_task').notNull(),
  shiftDate: text('shift_date').notNull(),
  endDate: text('end_date').notNull(),
  crewSize: integer('crew_size').notNull().default(1),
  dispatchStatus: text('dispatch_status').notNull().default('scheduled'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dailyLogs = pgTable('daily_logs', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  projectName: text('project_name').notNull(),
  logType: text('log_type').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  weather: text('weather').notNull().default(''),
  crewCount: integer('crew_count').notNull().default(0),
  status: text('status').notNull().default('open'),
  impactAmount: doublePrecision('impact_amount').notNull().default(0),
  logDate: text('log_date').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tenderProfiles = pgTable('tender_profiles', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  csdNumber: text('csd_number').notNull().default(''),
  csdStatus: text('csd_status').notNull().default('Compliant'),
  bbbeeLevel: integer('bbbee_level').notNull().default(4),
  cidbGrade: text('cidb_grade').notNull().default(''),
  cidbCrsNumber: text('cidb_crs_number').notNull().default(''),
  cipcRegistrationNumber: text('cipc_registration_number').notNull().default(''),
  sarsTaxNumber: text('sars_tax_number').notNull().default(''),
  taxClearancePin: text('tax_clearance_pin').notNull().default(''),
  taxClearanceExpiry: text('tax_clearance_expiry').notNull().default(''),
  uifReferenceNumber: text('uif_reference_number').notNull().default(''),
  coidaNumber: text('coida_number').notNull().default(''),
  physicalAddress: text('physical_address').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default(''),
  primaryProvince: text('primary_province').notNull().default('Gauteng'),
  coreCapabilities: text('core_capabilities').notNull().default(''),
  alertEmail: text('alert_email').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const companyDirectors = pgTable('company_directors', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  idNumber: text('id_number').notNull().default(''),
  roleTitle: text('role_title').notNull().default('Director'),
  shareholdingPct: doublePrecision('shareholding_pct').notNull().default(0),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  idVerified: boolean('id_verified').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tenderDocs = pgTable('tender_docs', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  docType: text('doc_type').notNull(),
  fileName: text('file_name').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  mimeType: text('mime_type').notNull().default('application/pdf'),
  registrationOrPin: text('registration_or_pin').notNull().default(''),
  issuer: text('issuer').notNull().default(''),
  expirationDate: text('expiration_date').notNull().default(''),
  status: text('status').notNull().default('verified'),
  ocrNotes: text('ocr_notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tenderOpportunities = pgTable('tender_opportunities', {
  id: text('id').primaryKey(),
  companyId: text('company_id')
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  ocid: text('ocid').notNull().default(''),
  referenceCode: text('reference_code').notNull(),
  title: text('title').notNull(),
  procuringEntity: text('procuring_entity').notNull(),
  province: text('province').notNull().default('National'),
  category: text('category').notNull().default('works'),
  closingDate: text('closing_date').notNull().default(''),
  estimatedValue: doublePrecision('estimated_value').notNull().default(0),
  currency: text('currency').notNull().default('ZAR'),
  portalUrl: text('portal_url').notNull().default('https://www.etenders.gov.za/'),
  workflowStatus: text('workflow_status').notNull().default('discovered'),
  qualified: boolean('qualified').notNull().default(false),
  matchScore: integer('match_score').notNull().default(0),
  biddingMethodSuggestion: text('bidding_method_suggestion').notNull().default(''),
  rationaleSummary: text('rationale_summary').notNull().default(''),
  missingDocsSummary: text('missing_docs_summary').notNull().default(''),
  draftCoverLetter: text('draft_cover_letter').notNull().default(''),
  draftMethodology: text('draft_methodology').notNull().default(''),
  draftPricingNotes: text('draft_pricing_notes').notNull().default(''),
  reminderEnabled: boolean('reminder_enabled').notNull().default(true),
  reminderLeadDays: integer('reminder_lead_days').notNull().default(7),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  companies: many(companies),
}));

export const companiesRelations = relations(companies, ({ one, many }) => ({
  owner: one(users, {
    fields: [companies.ownerId],
    references: [users.uid],
  }),
  clients: many(clients),
  leads: many(leads),
  projects: many(projects),
  estimates: many(estimates),
  subcontractors: many(subcontractors),
  dispatches: many(dispatches),
  dailyLogs: many(dailyLogs),
  tenderProfiles: many(tenderProfiles),
  tenderDocs: many(tenderDocs),
  tenderOpportunities: many(tenderOpportunities),
  companyDirectors: many(companyDirectors),
}));

export const subcontractorsRelations = relations(subcontractors, ({ many }) => ({
  documents: many(subcontractorDocs),
  dispatches: many(dispatches),
}));

export const projectsRelations = relations(projects, ({ many }) => ({
  dispatches: many(dispatches),
  dailyLogs: many(dailyLogs),
}));
