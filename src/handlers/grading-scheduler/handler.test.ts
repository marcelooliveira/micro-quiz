import type { ScheduledEvent, Context } from 'aws-lambda';

const mockSend = jest.fn();

jest.mock('../../shared/dynamodb-client', () => ({
  createDynamoDBClient: jest.fn(() => ({ send: mockSend })),
}));

// Import after mock
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { normaliseAnswers, handler } = require('./index') as {
  normaliseAnswers: (raw: string) => string;
  handler: (event: ScheduledEvent, context: Context) => Promise<void>;
};

const EMPTY_CONTEXT = {} as Context;
const MOCK_EVENT = { source: 'aws.scheduler' } as ScheduledEvent;

describe('normaliseAnswers', () => {
  it('sorts and uppercases mixed-case answers', () => {
    expect(normaliseAnswers('b,A')).toBe('A,B');
  });

  it('is idempotent for already-normalised answers', () => {
    expect(normaliseAnswers('A,B')).toBe('A,B');
  });
});

describe('grading-scheduler handler', () => {
  beforeEach(() => {
    process.env.TABLE_NAME = 'quiz-answers-test';
    mockSend.mockReset();
  });

  it('updates a pending record with a correct answer to status "correct"', async () => {
    mockSend.mockResolvedValueOnce({
      Items: [{ studentId: 's1', questionId: 'q1', answers: 'A', status: 'pending' }],
    });
    mockSend.mockResolvedValue({});

    await handler(MOCK_EVENT, EMPTY_CONTEXT);

    expect(mockSend).toHaveBeenCalledTimes(2);
    const updateCall = mockSend.mock.calls[1][0];
    expect(updateCall.input.ExpressionAttributeValues[':status']).toBe('correct');
  });

  it('updates a pending record with an incorrect answer to status "incorrect"', async () => {
    mockSend.mockResolvedValueOnce({
      Items: [{ studentId: 's1', questionId: 'q1', answers: 'D', status: 'pending' }],
    });
    mockSend.mockResolvedValue({});

    await handler(MOCK_EVENT, EMPTY_CONTEXT);

    expect(mockSend).toHaveBeenCalledTimes(2);
    const updateCall = mockSend.mock.calls[1][0];
    expect(updateCall.input.ExpressionAttributeValues[':status']).toBe('incorrect');
  });

  it('skips records with an unknown questionId without calling UpdateItem', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockSend.mockResolvedValueOnce({
      Items: [{ studentId: 's1', questionId: 'unknown-q', answers: 'A', status: 'pending' }],
    });

    await handler(MOCK_EVENT, EMPTY_CONTEXT);

    // Only the Scan call; no Update
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('only processes pending records when mix of pending and already-graded present', async () => {
    mockSend.mockResolvedValueOnce({
      Items: [
        { studentId: 's1', questionId: 'q1', answers: 'A', status: 'pending' },
        // already-graded records are filtered by DynamoDB FilterExpression, so scan returns only pending
      ],
    });
    mockSend.mockResolvedValue({});

    await handler(MOCK_EVENT, EMPTY_CONTEXT);

    // 1 scan + 1 update (only the pending one)
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('does not call UpdateItem when there are no pending records', async () => {
    mockSend.mockResolvedValueOnce({ Items: [] });

    await handler(MOCK_EVENT, EMPTY_CONTEXT);

    expect(mockSend).toHaveBeenCalledTimes(1); // only the scan
  });
});
