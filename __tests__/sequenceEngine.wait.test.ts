/**
 * Tests for the 'wait' node in advanceEnrollment.
 *
 * Strategy: mock @/lib/db and @/lib/sendgrid so no real HANA connection
 * is needed. Each test drives advanceEnrollment() with a hand-crafted
 * flow and checks what values the UPDATE query receives.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ─── Mocks (factories must not reference outer variables — hoisting rule) ─────

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
}));

vi.mock('@/lib/sendgrid', () => ({
  sendPersonalizedBatch: vi.fn().mockResolvedValue(undefined),
  fetchLiveMessageStatus: vi.fn().mockResolvedValue(null),
}));

// ─── Import after mocks ───────────────────────────────────────────────────────

import { advanceEnrollment } from '@/lib/sequenceEngine';
import type { SequenceFlow } from '@/lib/types';
import * as db from '@/lib/db';

const mockQuery = vi.mocked(db.query);

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Returns the params array from the final UPDATE SEQUENCE_ENROLLMENTS call */
function captureUpdateParams(calls: unknown[][]): unknown[] {
  const last = [...calls].reverse().find((args) =>
    typeof args[0] === 'string' && (args[0] as string).includes('UPDATE') && (args[0] as string).includes('SEQUENCE_ENROLLMENTS'),
  );
  if (!last) throw new Error('No UPDATE SEQUENCE_ENROLLMENTS call found');
  return last[1] as unknown[];
}

/** Parses the NEXT_RUN_AT param (index 2) as a Date — accepts string or Date */
function nextRunAtDate(params: unknown[]): Date {
  const val = params[2];
  if (typeof val === 'string') return new Date(val);
  if (val instanceof Date) return val;
  throw new Error(`Unexpected NEXT_RUN_AT type: ${typeof val} (${JSON.stringify(val)})`);
}

/** Builds a minimal SequenceFlow: start → wait → email → end */
function makeWaitFlow(waitData: Record<string, unknown>): SequenceFlow {
  return {
    nodes: [
      { id: 'n-start', type: 'start',  position: { x: 0, y: 0 }, data: {} },
      { id: 'n-wait',  type: 'wait',   position: { x: 0, y: 1 }, data: waitData },
      { id: 'n-email', type: 'email',  position: { x: 0, y: 2 }, data: {
        template: { subject: 'Test', htmlBody: '<p>hi</p>', textBody: 'hi', fromEmail: '', fromName: '' },
      }},
      { id: 'n-end',   type: 'end',    position: { x: 0, y: 3 }, data: {} },
    ],
    edges: [
      { id: 'e1', source: 'n-start', target: 'n-wait' },
      { id: 'e2', source: 'n-wait',  target: 'n-email' },
      { id: 'e3', source: 'n-email', target: 'n-end' },
    ],
  };
}

/** Builds a minimal SequenceFlow: start → email → wait → email2 → end */
function makeEmailWaitEmailFlow(waitData: Record<string, unknown>): SequenceFlow {
  return {
    nodes: [
      { id: 'n-start',  type: 'start',  position: { x: 0, y: 0 }, data: {} },
      { id: 'n-email1', type: 'email',  position: { x: 0, y: 1 }, data: {
        template: { subject: 'Email 1', htmlBody: '<p>1</p>', textBody: '1', fromEmail: '', fromName: '' },
      }},
      { id: 'n-wait',   type: 'wait',   position: { x: 0, y: 2 }, data: waitData },
      { id: 'n-email2', type: 'email',  position: { x: 0, y: 3 }, data: {
        template: { subject: 'Email 2', htmlBody: '<p>2</p>', textBody: '2', fromEmail: '', fromName: '' },
      }},
      { id: 'n-end',    type: 'end',    position: { x: 0, y: 4 }, data: {} },
    ],
    edges: [
      { id: 'e1', source: 'n-start',  target: 'n-email1' },
      { id: 'e2', source: 'n-email1', target: 'n-wait' },
      { id: 'e3', source: 'n-wait',   target: 'n-email2' },
      { id: 'e4', source: 'n-email2', target: 'n-end' },
    ],
  };
}

/** Enrollment positioned at the wait node (i.e. email 1 already sent) */
function makeEnrollmentAtWait(waitNodeId = 'n-wait') {
  return {
    ID: 'enroll-1',
    EMAIL_ADDRESS: 'test@example.com',
    CURRENT_NODE: waitNodeId,
    NEXT_RUN_AT: new Date(Date.now() - 1000).toISOString(),
    LAST_BATCH_ID: 'batch-aaa',
    METADATA: null,
  };
}

/** Enrollment positioned at the email node after the wait (i.e. wait already passed) */
function makeEnrollmentAtEmail2() {
  return {
    ID: 'enroll-1',
    EMAIL_ADDRESS: 'test@example.com',
    CURRENT_NODE: 'n-email2',
    NEXT_RUN_AT: new Date(Date.now() - 1000).toISOString(),
    LAST_BATCH_ID: 'batch-aaa',
    METADATA: null,
  };
}

// ─── Setup default query mock responses ──────────────────────────────────────

function setupQueryMocks(
  enrollment: ReturnType<typeof makeEnrollmentAtWait>,
  flow: SequenceFlow,
) {
  mockQuery.mockImplementation((sql: string) => {
    if (sql.includes('SELECT') && sql.includes('SEQUENCE_ENROLLMENTS') && sql.includes('WHERE ID')) {
      return Promise.resolve({ rows: [enrollment] });
    }
    if (sql.includes('SELECT') && sql.includes('FLOW_JSON')) {
      return Promise.resolve({ rows: [{ FLOW_JSON: JSON.stringify(flow) }] });
    }
    return Promise.resolve({ rows: [] });
  });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('wait node — duration-based', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sets NEXT_RUN_AT ~3 minutes in the future for a 3-minute wait', async () => {
    const flow = makeWaitFlow({ amount: 3, unit: 'minutes' });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    const before = new Date();
    const result = await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');
    const after = new Date();

    expect(result).toBe('waiting');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const nextRunAt = nextRunAtDate(params);
    const expectedMin = new Date(before.getTime() + 3 * 60 * 1000 - 2000);
    const expectedMax = new Date(after.getTime()  + 3 * 60 * 1000 + 2000);
    expect(nextRunAt.getTime()).toBeGreaterThanOrEqual(expectedMin.getTime());
    expect(nextRunAt.getTime()).toBeLessThanOrEqual(expectedMax.getTime());
  });

  it('sets NEXT_RUN_AT ~2 hours in the future for a 2-hour wait', async () => {
    const flow = makeWaitFlow({ amount: 2, unit: 'hours' });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    const before = new Date();
    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const nextRunAt = nextRunAtDate(params);
    const expectedMin = new Date(before.getTime() + 2 * 60 * 60 * 1000 - 2000);
    const expectedMax = new Date(before.getTime() + 2 * 60 * 60 * 1000 + 2000);
    expect(nextRunAt.getTime()).toBeGreaterThanOrEqual(expectedMin.getTime());
    expect(nextRunAt.getTime()).toBeLessThanOrEqual(expectedMax.getTime());
  });

  it('sets NEXT_RUN_AT ~1 day in the future for a 1-day wait', async () => {
    const flow = makeWaitFlow({ amount: 1, unit: 'days' });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    const before = new Date();
    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const nextRunAt = nextRunAtDate(params);
    const expectedMin = new Date(before.getTime() + 24 * 60 * 60 * 1000 - 2000);
    const expectedMax = new Date(before.getTime() + 24 * 60 * 60 * 1000 + 2000);
    expect(nextRunAt.getTime()).toBeGreaterThanOrEqual(expectedMin.getTime());
    expect(nextRunAt.getTime()).toBeLessThanOrEqual(expectedMax.getTime());
  });

  it('advances CURRENT_NODE to the email node after the wait (not staying on wait)', async () => {
    const flow = makeWaitFlow({ amount: 3, unit: 'minutes' });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    expect(params[0]).toBe('n-email');
  });

  it('passes NEXT_RUN_AT as a parseable timestamp string to the DB', async () => {
    const flow = makeWaitFlow({ amount: 5, unit: 'minutes' });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const val = params[2];
    expect(typeof val).toBe('string');
    // hdb TIMESTAMP regex requires: YYYY-MM-DDT or YYYY-MM-DD HH:MM:SS
    expect(val).toMatch(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/);
  });

  it('handles legacy "days" field (old flow format)', async () => {
    const flow = makeWaitFlow({ days: 2 });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    const before = new Date();
    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const nextRunAt = nextRunAtDate(params);
    const expectedMin = new Date(before.getTime() + 2 * 24 * 60 * 60 * 1000 - 2000);
    const expectedMax = new Date(before.getTime() + 2 * 24 * 60 * 60 * 1000 + 2000);
    expect(nextRunAt.getTime()).toBeGreaterThanOrEqual(expectedMin.getTime());
    expect(nextRunAt.getTime()).toBeLessThanOrEqual(expectedMax.getTime());
  });
});

describe('wait node — specific date', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sets NEXT_RUN_AT to 23:59 UTC on the specified date', async () => {
    const flow = makeWaitFlow({ date: '2099-12-25' });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const nextRunAt = nextRunAtDate(params);
    expect(nextRunAt.toISOString()).toBe('2099-12-25T23:59:00.000Z');
  });

  it('uses full ISO datetime string as-is (not forced to end-of-day)', async () => {
    const isoStr = '2099-06-01T12:00:00Z';
    const flow = makeWaitFlow({ date: isoStr });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const nextRunAt = nextRunAtDate(params);
    expect(nextRunAt.toISOString()).toBe('2099-06-01T12:00:00.000Z');
  });

  it('null date falls back to duration-based wait', async () => {
    const flow = makeWaitFlow({ date: null, amount: 1, unit: 'hours' });
    setupQueryMocks({ ...makeEnrollmentAtWait(), CURRENT_NODE: 'n-wait' }, flow);

    const before = new Date();
    await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    const params = captureUpdateParams(mockQuery.mock.calls);
    const nextRunAt = nextRunAtDate(params);
    const expectedMin = new Date(before.getTime() + 60 * 60 * 1000 - 2000);
    expect(nextRunAt.getTime()).toBeGreaterThanOrEqual(expectedMin.getTime());
  });
});

describe('wait node — full sequence flow (email → wait → email)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('run 1: sends email1, parks at wait node (CURRENT_NODE=n-wait, NEXT_RUN_AT≈now)', async () => {
    const flow = makeEmailWaitEmailFlow({ amount: 3, unit: 'minutes' });
    const enrollment = {
      ID: 'enroll-1', EMAIL_ADDRESS: 'test@example.com', CURRENT_NODE: 'n-email1',
      NEXT_RUN_AT: new Date(Date.now() - 1000).toISOString(), LAST_BATCH_ID: '', METADATA: null,
    };
    setupQueryMocks(enrollment, flow);

    const { sendPersonalizedBatch } = await import('@/lib/sendgrid');
    const before = new Date();
    const result = await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    expect(result).toBe('waiting');
    expect(sendPersonalizedBatch).toHaveBeenCalledOnce();
    expect(vi.mocked(sendPersonalizedBatch).mock.calls[0][1]).toMatchObject({ subject: 'Email 1' });

    const params = captureUpdateParams(mockQuery.mock.calls);
    expect(params[0]).toBe('n-wait');

    // NEXT_RUN_AT should be ~now (no delay yet)
    const nextRunAt = nextRunAtDate(params);
    expect(nextRunAt.getTime()).toBeGreaterThanOrEqual(before.getTime() - 5000);
    expect(nextRunAt.getTime()).toBeLessThanOrEqual(before.getTime() + 5000);
  });

  it('run 2: processes wait node — CURRENT_NODE=n-email2, NEXT_RUN_AT≈now+3min', async () => {
    const flow = makeEmailWaitEmailFlow({ amount: 3, unit: 'minutes' });
    const enrollment = {
      ID: 'enroll-1', EMAIL_ADDRESS: 'test@example.com', CURRENT_NODE: 'n-wait',
      NEXT_RUN_AT: new Date(Date.now() - 1000).toISOString(), LAST_BATCH_ID: 'batch-aaa', METADATA: null,
    };
    setupQueryMocks(enrollment, flow);

    const { sendPersonalizedBatch } = await import('@/lib/sendgrid');
    const before = new Date();
    const result = await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    expect(result).toBe('waiting');
    expect(sendPersonalizedBatch).not.toHaveBeenCalled();

    const params = captureUpdateParams(mockQuery.mock.calls);
    expect(params[0]).toBe('n-email2');

    const nextRunAt = nextRunAtDate(params);
    const expectedMin = new Date(before.getTime() + 3 * 60 * 1000 - 2000);
    expect(nextRunAt.getTime()).toBeGreaterThanOrEqual(expectedMin.getTime());
  });

  it('run 3: sends email2, parks at end node (CURRENT_NODE=n-end)', async () => {
    const flow = makeEmailWaitEmailFlow({ amount: 3, unit: 'minutes' });
    setupQueryMocks(makeEnrollmentAtEmail2(), flow);

    const { sendPersonalizedBatch } = await import('@/lib/sendgrid');
    const result = await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');

    expect(result).toBe('waiting');
    expect(sendPersonalizedBatch).toHaveBeenCalledOnce();
    expect(vi.mocked(sendPersonalizedBatch).mock.calls[0][1]).toMatchObject({ subject: 'Email 2' });

    const params = captureUpdateParams(mockQuery.mock.calls);
    expect(params[0]).toBe('n-end');
  });

  it('run 4: processes end node — enrollment STATUS=completed', async () => {
    const flow = makeEmailWaitEmailFlow({ amount: 3, unit: 'minutes' });
    const enrollment = {
      ID: 'enroll-1', EMAIL_ADDRESS: 'test@example.com', CURRENT_NODE: 'n-end',
      NEXT_RUN_AT: new Date(Date.now() - 1000).toISOString(), LAST_BATCH_ID: 'batch-bbb', METADATA: null,
    };
    setupQueryMocks(enrollment, flow);

    const result = await advanceEnrollment('enroll-1', 'seq-1', 'from@test.com', 'Test');
    expect(result).toBe('completed');
  });
});

describe('wait node — skipped enrollment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns "skipped" if enrollment is not found or not active', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const result = await advanceEnrollment('missing-id', 'seq-1', 'from@test.com', 'Test');
    expect(result).toBe('skipped');
  });
});
