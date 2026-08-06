import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { getTableName } from 'drizzle-orm';
import { createDrizzleConnection } from './drizzle/client.js';
import { students } from './drizzle/schema.js';

describe('Drizzle PostgreSQL foundation', () => {
  test('maps the existing students table without creating a connection', () => {
    assert.equal(getTableName(students), 'students');
    assert.equal(students.id.name, 'id');
    assert.equal(students.coachId.name, 'coach_id');
    assert.equal(students.healthDisclaimerAckAt.name, 'health_disclaimer_ack_at');
  });

  test('is disabled safely when no connection string is provided', () => {
    assert.throws(
      () => createDrizzleConnection(''),
      /DATABASE_URL is required/,
    );
  });
});
