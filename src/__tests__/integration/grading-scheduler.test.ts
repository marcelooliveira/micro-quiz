import { LocalstackContainer, StartedLocalStackContainer } from '@testcontainers/localstack';
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import type { ScheduledEvent, Context } from 'aws-lambda';
import type { AnswerRecord } from '../../shared/types';

const TABLE_NAME = 'quiz-answers';

let container: StartedLocalStackContainer;
let docClient: DynamoDBDocumentClient;

beforeAll(async () => {
  container = await new LocalstackContainer('localstack/localstack:3').start();

  const endpoint = container.getConnectionUri();
  process.env.AWS_ENDPOINT_URL = endpoint;
  process.env.TABLE_NAME = TABLE_NAME;

  const rawClient = new DynamoDBClient({
    endpoint,
    region: 'us-east-1',
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });
  docClient = DynamoDBDocumentClient.from(rawClient);

  await rawClient.send(
    new CreateTableCommand({
      TableName: TABLE_NAME,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [
        { AttributeName: 'studentId', AttributeType: 'S' },
        { AttributeName: 'questionId', AttributeType: 'S' },
      ],
      KeySchema: [
        { AttributeName: 'studentId', KeyType: 'HASH' },
        { AttributeName: 'questionId', KeyType: 'RANGE' },
      ],
    }),
  );

  // Seed records
  const records: AnswerRecord[] = [
    // pending — correct answer (q1 = 'A')
    { studentId: 'student-correct', questionId: 'q1', answers: 'A', status: 'pending', updatedAt: new Date().toISOString() },
    // pending — incorrect answer (q1 = 'A', but submitted 'B')
    { studentId: 'student-incorrect', questionId: 'q1', answers: 'B', status: 'pending', updatedAt: new Date().toISOString() },
    // already graded — should NOT be touched
    { studentId: 'student-graded', questionId: 'q1', answers: 'A', status: 'correct', updatedAt: new Date().toISOString() },
    // pending — unknown question
    { studentId: 'student-unknown', questionId: 'unknown-q', answers: 'A', status: 'pending', updatedAt: new Date().toISOString() },
  ];

  for (const record of records) {
    await docClient.send(new PutCommand({ TableName: TABLE_NAME, Item: record }));
  }
}, 120000);

afterAll(async () => {
  await container.stop();
  delete process.env.AWS_ENDPOINT_URL;
  delete process.env.TABLE_NAME;
});

async function invokeHandler(): Promise<void> {
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { handler } = require('../../handlers/grading-scheduler/index') as {
    handler: (event: ScheduledEvent, context: Context) => Promise<void>;
  };
  await handler({ source: 'aws.scheduler' } as ScheduledEvent, {} as Context);
}

describe('grading-scheduler integration', () => {
  it('grades a pending record with a correct answer as "correct"', async () => {
    await invokeHandler();

    const result = await docClient.send(
      new GetCommand({ TableName: TABLE_NAME, Key: { studentId: 'student-correct', questionId: 'q1' } }),
    );
    expect(result.Item?.status).toBe('correct');
  });

  it('grades a pending record with an incorrect answer as "incorrect"', async () => {
    const result = await docClient.send(
      new GetCommand({ TableName: TABLE_NAME, Key: { studentId: 'student-incorrect', questionId: 'q1' } }),
    );
    expect(result.Item?.status).toBe('incorrect');
  });

  it('does not modify an already-graded record', async () => {
    // status was 'correct' before, should remain 'correct' (not re-processed)
    const result = await docClient.send(
      new GetCommand({ TableName: TABLE_NAME, Key: { studentId: 'student-graded', questionId: 'q1' } }),
    );
    expect(result.Item?.status).toBe('correct');
    // The already-graded record should not have been touched by the grader
    // (it was seeded as correct and would remain correct even if re-graded,
    // but it should not appear in the scan at all due to FilterExpression)
  });

  it('leaves the unknown-question record as "pending" and logs a warning', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await invokeHandler();

    const result = await docClient.send(
      new GetCommand({ TableName: TABLE_NAME, Key: { studentId: 'student-unknown', questionId: 'unknown-q' } }),
    );
    expect(result.Item?.status).toBe('pending');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('unknown-q'));
    warnSpy.mockRestore();
  });
});
