import { LocalstackContainer, StartedLocalStackContainer } from '@testcontainers/localstack';
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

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
}, 120000);

afterAll(async () => {
  await container.stop();
  delete process.env.AWS_ENDPOINT_URL;
  delete process.env.TABLE_NAME;
});

function makeEvent(body: unknown): Partial<APIGatewayProxyEvent> {
  return { body: JSON.stringify(body) };
}

async function invokeHandler(body: unknown): Promise<APIGatewayProxyResult> {
  // Re-require to pick up updated env vars
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { handler } = require('../../handlers/answer-submission/index') as {
    handler: (event: Partial<APIGatewayProxyEvent>) => Promise<APIGatewayProxyResult>;
  };
  return handler(makeEvent(body));
}

describe('answer-submission integration', () => {
  it('stores a valid submission in DynamoDB and returns 200', async () => {
    const result = await invokeHandler({ studentId: 'student1', questionId: 'q1', answers: 'A' });

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ studentId: 'student1', questionId: 'q1', status: 'pending' });

    const stored = await docClient.send(
      new GetCommand({ TableName: TABLE_NAME, Key: { studentId: 'student1', questionId: 'q1' } }),
    );
    expect(stored.Item).toMatchObject({ studentId: 'student1', questionId: 'q1', answers: 'A', status: 'pending' });
  });

  it('overwrites record on re-submission', async () => {
    await invokeHandler({ studentId: 'student2', questionId: 'q1', answers: 'A' });
    const result = await invokeHandler({ studentId: 'student2', questionId: 'q1', answers: 'B' });

    expect(result.statusCode).toBe(200);

    const stored = await docClient.send(
      new GetCommand({ TableName: TABLE_NAME, Key: { studentId: 'student2', questionId: 'q1' } }),
    );
    expect(stored.Item?.answers).toBe('B');
  });

  it('returns 400 when a required field is missing', async () => {
    const result = await invokeHandler({ questionId: 'q1', answers: 'A' });

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Missing required field: studentId' });
  });

  it('returns 400 when answers format is invalid', async () => {
    const result = await invokeHandler({ studentId: 's1', questionId: 'q1', answers: 'A,2' });

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body).toEqual({ error: 'Invalid answers format: only letters and commas are allowed' });
  });
});
