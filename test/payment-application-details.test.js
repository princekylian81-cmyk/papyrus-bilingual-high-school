import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const [server, paymentScript, paymentPage, appPaymentPage, pagesWorkflow] = await Promise.all([
  readFile(new URL('../server.js', import.meta.url), 'utf8'),
  readFile(new URL('../app/payment.js', import.meta.url), 'utf8'),
  readFile(new URL('../payment.html', import.meta.url), 'utf8'),
  readFile(new URL('../app/payment.html', import.meta.url), 'utf8'),
  readFile(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8')
]);

test('payment page displays the details submitted with the application', () => {
  const parentView = server.match(/function parentView\(application\) \{([\s\S]*?)\n\}/)?.[1] || '';

  assert.match(paymentPage, /<script src="class-equivalents\.js"><\/script>/);
  assert.match(pagesWorkflow, /class-equivalents\.js\s+_site\//);

  for (const field of ['dateOfBirth', 'gender', 'guardianName', 'fatherPhone', 'motherPhone', 'email']) {
    assert.match(parentView, new RegExp(`${field}: application\\.${field}`));
  }

  for (const elementId of [
    'summary-student',
    'summary-date-of-birth',
    'summary-gender',
    'summary-class',
    'summary-education-type',
    'summary-specialty',
    'summary-guardian',
    'summary-email',
    'summary-father-phone',
    'summary-mother-phone',
    'summary-amount'
  ]) {
    assert.match(paymentPage, new RegExp(`id="${elementId}"`));
    assert.match(appPaymentPage, new RegExp(`id="${elementId}"`));
    assert.match(paymentScript, new RegExp(`getElementById\\('${elementId}'\\)`));
  }

  for (const [element, field] of [
    ['summaryStudent', 'studentName'],
    ['summaryDateOfBirth', 'dateOfBirth'],
    ['summaryGender', 'gender'],
    ['summaryEducationType', 'educationType'],
    ['summarySpecialty', 'specialty'],
    ['summaryGuardian', 'guardianName'],
    ['summaryEmail', 'email'],
    ['summaryFatherPhone', 'fatherPhone'],
    ['summaryMotherPhone', 'motherPhone']
  ]) {
    assert.match(paymentScript, new RegExp(`${element}\\.textContent = .*currentApplication\\.${field}`));
  }
});
