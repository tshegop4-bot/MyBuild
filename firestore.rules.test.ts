/**
 * FrameLine Security Rules Adversarial Test Suite (Phase 0 TDD)
 * Verifies the "Dirty Dozen" adversarial payloads against firestore.rules.
 */

export interface AdversarialPayloadCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialPayloadCase[] = [
  {
    id: 1,
    name: 'Unauthenticated lead creation',
    operation: 'create',
    path: '/companies/comp_1/leads/lead_1',
    auth: null,
    payload: { id: 'lead_1', companyId: 'comp_1', ownerId: 'user_1', title: 'Steel Annex' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Identity spoofing ownerId on company creation',
    operation: 'create',
    path: '/companies/comp_spoof',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: { id: 'comp_spoof', ownerId: 'victim_uid', name: 'Spoof Builders' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-assigned admin role on user registration',
    operation: 'create',
    path: '/users/attacker_uid',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: { uid: 'attacker_uid', displayName: 'Attacker', email: 'attacker@example.com', role: 'admin' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified email spoofing bootstrapped admin',
    operation: 'get',
    path: '/users/victim_uid',
    auth: { uid: 'spoof_uid', email: 'Tshegop4@gmail.com', email_verified: false },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-tenant write to another owner company',
    operation: 'create',
    path: '/companies/victim_comp/leads/lead_x',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: { id: 'lead_x', companyId: 'victim_comp', ownerId: 'attacker_uid', title: 'Hijack' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow ghost field injection on estimate',
    operation: 'create',
    path: '/companies/comp_1/estimates/est_1',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { id: 'est_1', companyId: 'comp_1', ownerId: 'user_1', ghostBypass: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Path variable ID poisoning',
    operation: 'create',
    path: '/companies/comp_1/projects/invalid$id!',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { id: 'invalid$id!', companyId: 'comp_1', ownerId: 'user_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Value poisoning wrong type on estimatedValue',
    operation: 'update',
    path: '/companies/comp_1/leads/lead_1',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { estimatedValue: 'not-a-number' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'String length exhaustion on FieldLog summary',
    operation: 'create',
    path: '/companies/comp_1/dailyLogs/log_1',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { summary: 'A'.repeat(2000) },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Forged createdAt timestamp',
    operation: 'create',
    path: '/companies/comp_1/clients/client_1',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal state mutation on completed project',
    operation: 'update',
    path: '/companies/comp_1/projects/proj_completed',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { status: 'active' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-owner list query scraping',
    operation: 'list',
    path: '/companies/victim_comp/clients',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
];
