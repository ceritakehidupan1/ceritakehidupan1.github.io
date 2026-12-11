export interface DirtyPayloadCase {
  id: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedResult: 'PERMISSION_DENIED';
  description: string;
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyPayloadCase[] = [
  {
    id: 'DD-01',
    targetPath: '/links/link-01',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Unauthenticated request attempting to create a short link',
    payload: { ownerId: 'anon', slug: 'promo', destinationUrl: 'https://ceritakehidupan.web.id' }
  },
  {
    id: 'DD-02',
    targetPath: '/links/link-01',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Unverified email user attempting write operation',
    payload: { ownerId: 'user-1', slug: 'promo', destinationUrl: 'https://ceritakehidupan.web.id' }
  },
  {
    id: 'DD-03',
    targetPath: '/links/link-02',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Identity spoofing with mismatched ownerId',
    payload: { ownerId: 'victim-uid', slug: 'hijack', destinationUrl: 'https://ceritakehidupan.web.id' }
  },
  {
    id: 'DD-04',
    targetPath: '/links/link-03',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Shadow field injection (isAdmin: true) rejected by hasOnly()',
    payload: { ownerId: 'user-1', slug: 'shadow', isAdmin: true }
  },
  {
    id: 'DD-05',
    targetPath: '/links/link-04',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'XSS javascript: URI rejected by destinationUrl regex',
    payload: { ownerId: 'user-1', slug: 'xss', destinationUrl: 'javascript:alert(1)' }
  },
  {
    id: 'DD-06',
    targetPath: '/links/' + 'a'.repeat(140),
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Oversized document ID rejected by isValidId()',
    payload: { ownerId: 'user-1', slug: 'long' }
  },
  {
    id: 'DD-07',
    targetPath: '/links/link-05',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Forged client timestamp rejected by createdAt == request.time',
    payload: { ownerId: 'user-1', slug: 'time', createdAt: '2020-01-01T00:00:00Z' }
  },
  {
    id: 'DD-08',
    targetPath: '/links',
    operation: 'list',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Unscoped collection list query without ownerId filter',
  },
  {
    id: 'DD-09',
    targetPath: '/users/other-user-uid',
    operation: 'get',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Cross-user PII read attempt on /users/{userId}',
  },
  {
    id: 'DD-10',
    targetPath: '/clickEvents/click-orphan',
    operation: 'create',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Orphaned click event without matching parent link and atomic batch update',
    payload: { linkId: 'nonexistent', ownerId: 'user-1', slug: 'ghost' }
  },
  {
    id: 'DD-11',
    targetPath: '/links/link-01',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Reassigning immutable ownerId during update',
    payload: { ownerId: 'attacker-uid' }
  },
  {
    id: 'DD-12',
    targetPath: '/links/link-01',
    operation: 'update',
    expectedResult: 'PERMISSION_DENIED',
    description: 'Negative clickCount or invalid status enum value poisoning',
    payload: { clickCount: -50, status: 'deleted' }
  }
];
