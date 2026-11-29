import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAdminNotificationHub } from '../admin-notification-hub.js';

function createResponse() {
  const chunks = [];
  return {
    chunks,
    write(chunk) {
      chunks.push(chunk);
    }
  };
}

test('registration events reach active admin streams without applicant details', () => {
  const hub = createAdminNotificationHub();
  const first = createResponse();
  const second = createResponse();
  const applicationId = 'c2b9ecf7-6441-4c0f-9311-38b47ef62028';

  hub.subscribe(first);
  hub.subscribe(second);
  hub.publishRegistration(applicationId);

  const event = `event: new-registration\ndata: ${JSON.stringify({ applicationId })}\n\n`;
  assert.deepEqual(first.chunks, [event]);
  assert.deepEqual(second.chunks, [event]);
});

test('unsubscribed admin streams no longer receive registration events', () => {
  const hub = createAdminNotificationHub();
  const response = createResponse();
  const unsubscribe = hub.subscribe(response);

  unsubscribe();
  hub.publishRegistration('c2b9ecf7-6441-4c0f-9311-38b47ef62028');

  assert.deepEqual(response.chunks, []);
});

test('closed admin streams are ignored and removed', () => {
  const hub = createAdminNotificationHub();
  const response = createResponse();
  response.destroyed = true;

  hub.subscribe(response);
  hub.publishRegistration('c2b9ecf7-6441-4c0f-9311-38b47ef62028');

  assert.deepEqual(response.chunks, []);
});
