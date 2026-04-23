import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

const mockSend = jest.fn();

jest.mock('../../shared/dynamodb-client', () => ({
  createDynamoDBClient: jest.fn(() => ({ send: mockSend })),
}));

// Import after mock is set up
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { handler } = require('./index') as { handler: (event: Partial<APIGatewayProxyEvent>) => Promise<APIGatewayProxyResult> };

function makeEvent(body: unknown): Partial<APIGatewayProxyEvent> {
  return { body: JSON.stringify(body) };
}

describe('answer-submission handler', () => {
  beforeEach(() => {
    mockSend.mockResolvedValue({});
    process.env.TABLE_NAME = 'quiz-answers-test';
  });

  it('returns 200 with studentId, questionId, status:pending for a valid submission', async () => {
    const event = makeEvent({ studentId: 's1', questionId: 'q1', answers: 'A' });
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ studentId: 's1', questionId: 'q1', status: 'pending' });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('returns 200 on re-submission (PutItem always overwrites)', async () => {
    const event = makeEvent({ studentId: 's1', questionId: 'q1', answers: 'B' });
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.status).toBe('pending');
  });

  it('returns 400 when studentId is missing', async () => {
    const event = makeEvent({ questionId: 'q1', answers: 'A' });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Missing required field: studentId' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('returns 400 when questionId is missing', async () => {
    const event = makeEvent({ studentId: 's1', answers: 'A' });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Missing required field: questionId' });
  });

  it('returns 400 when answers is missing', async () => {
    const event = makeEvent({ studentId: 's1', questionId: 'q1' });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Missing required field: answers' });
  });

  it('returns 400 when answers contains invalid characters', async () => {
    const event = makeEvent({ studentId: 's1', questionId: 'q1', answers: 'A,1' });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Invalid answers format: only letters and commas are allowed' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('returns 400 when answers contains spaces', async () => {
    const event = makeEvent({ studentId: 's1', questionId: 'q1', answers: 'A, B' });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Invalid answers format: only letters and commas are allowed' });
  });

  it('returns 500 when DynamoDB throws', async () => {
    mockSend.mockRejectedValueOnce(new Error('DynamoDB unavailable'));
    const event = makeEvent({ studentId: 's1', questionId: 'q1', answers: 'A' });
    const result = await handler(event);

    expect(result.statusCode).toBe(500);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Internal error' });
  });
});
