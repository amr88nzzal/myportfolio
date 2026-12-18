// Unit tests for the self-hosted contact-form anti-spam guard.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTACT_CHALLENGE_SCORE, CONTACT_SPAM_SCORE,
  canSendContactNotification, consumeContactFormToken, contactFingerprints,
  emptyContactGuardState, evaluateContactGuard, hashGuardValue,
  issueContactChallenge, issueContactFormToken, normalizeContactGuardState,
  pruneContactGuardState, recordContactChallengeAttempt, retainContactMessages,
  scoreContactMessage, verifyContactChallenge, verifyContactFormToken
} from '../backend/contactGuard';

const SECRET = 'test-secret-that-is-not-used-in-production';
const NOW = 1_800_000_000_000;

function hashes(ip = '203.0.113.10', email = 'person@example.com', subject = 'ERP role', message = 'Hello, I would like to discuss a role.') {
  return {
    ipHash: hashGuardValue(SECRET, 'ip', ip),
    ...contactFingerprints(SECRET, email, subject, message)
  };
}

test('form token: valid after the minimum age', () => {
  const state = emptyContactGuardState();
  const issued = issueContactFormToken(SECRET, NOW, 'nonce-valid-1234567890');
  assert.equal(verifyContactFormToken(SECRET, issued.token, state, NOW + 4_000).status, 'ok');
});

test('form token: too fast, expired, forged, and wrong secret are rejected', () => {
  const state = emptyContactGuardState();
  const issued = issueContactFormToken(SECRET, NOW, 'nonce-fast-12345678901');
  const fast = verifyContactFormToken(SECRET, issued.token, state, NOW + 1_000);
  assert.equal(fast.status, 'too_fast');
  assert.equal(fast.retryAfterSec, 3);
  assert.equal(verifyContactFormToken(SECRET, issued.token, state, NOW + 2 * 60 * 60 * 1000 + 1).status, 'expired');
  const [payload, signature] = issued.token.split('.');
  assert.equal(verifyContactFormToken(SECRET, `${payload}.${signature.slice(0, -2)}xx`, state, NOW + 5_000).status, 'invalid');
  assert.equal(verifyContactFormToken('another-secret', issued.token, state, NOW + 5_000).status, 'invalid');
  for (const junk of [undefined, '', 'abc', 'a.b.c', 42]) {
    assert.equal(verifyContactFormToken(SECRET, junk, state, NOW + 5_000).status, 'invalid');
  }
});

test('form token: a consumed token cannot be reused', () => {
  const state = emptyContactGuardState();
  const issued = issueContactFormToken(SECRET, NOW, 'nonce-reuse-1234567890');
  const check = verifyContactFormToken(SECRET, issued.token, state, NOW + 5_000);
  assert.equal(check.status, 'ok');
  consumeContactFormToken(state, check);
  assert.equal(verifyContactFormToken(SECRET, issued.token, state, NOW + 6_000).status, 'reused');
});

test('persistent limits: 3 per IP/hour and 2 per e-mail/day, with challenge on repeats', () => {
  const state = emptyContactGuardState();
  const first = hashes();
  state.attempts.push({ ...first, at: NOW - 3_000, outcome: 'inbox' });

  let evaluation = evaluateContactGuard(state, hashes('203.0.113.10', 'other@example.com', 'Other', 'A different message.'), 0, NOW);
  assert.equal(evaluation.ipCount, 1);
  assert.equal(evaluation.challengeRequired, false);

  state.attempts.push({ ...hashes('203.0.113.10', 'second@example.com', 'Second', 'Second message.'), at: NOW - 2_000, outcome: 'inbox' });
  evaluation = evaluateContactGuard(state, hashes('203.0.113.10', 'third@example.com', 'Third', 'Third message.'), 0, NOW);
  assert.equal(evaluation.ipCount, 2);
  assert.equal(evaluation.challengeRequired, true);
  assert.ok(evaluation.challengeReasons.includes('rapid_ip_repeat'));

  state.attempts.push({ ...hashes('203.0.113.10', 'fourth@example.com', 'Fourth', 'Fourth message.'), at: NOW - 1_000, outcome: 'spam' });
  evaluation = evaluateContactGuard(state, hashes('203.0.113.10', 'fifth@example.com', 'Fifth', 'Fifth message.'), 0, NOW);
  assert.equal(evaluation.hardLimit, 'ip');
  assert.ok((evaluation.retryAfterSec || 0) > 0);

  const emailState = emptyContactGuardState();
  emailState.attempts.push(
    { ...hashes('198.51.100.1', 'same@example.com', 'One', 'First distinct message.'), at: NOW - 2_000, outcome: 'inbox' },
    { ...hashes('198.51.100.2', 'same@example.com', 'Two', 'Second distinct message.'), at: NOW - 1_000, outcome: 'inbox' }
  );
  evaluation = evaluateContactGuard(emailState, hashes('198.51.100.3', 'same@example.com', 'Three', 'Third distinct message.'), 0, NOW);
  assert.equal(evaluation.emailCount, 2);
  assert.equal(evaluation.hardLimit, 'email');
});

test('duplicate fingerprint: normalized repeats match for 7 days without consuming allowance', () => {
  const state = emptyContactGuardState();
  const original = hashes('203.0.113.20', 'Person@Example.com', 'ERP role', 'Hello, I would like to discuss a role!');
  state.attempts.push({ ...original, at: NOW - 1_000, outcome: 'inbox' });
  const repeat = hashes('198.51.100.20', 'person@example.com', 'Different subject', 'hello i would like to discuss a role');
  assert.equal(evaluateContactGuard(state, repeat, 0, NOW).duplicate, true);

  state.attempts.push({ ...repeat, at: NOW, outcome: 'duplicate' });
  const distinct = hashes('198.51.100.20', 'person@example.com', 'New topic', 'A genuinely new message about another topic.');
  const evaluation = evaluateContactGuard(state, distinct, 0, NOW + 1_000);
  assert.equal(evaluation.duplicate, false);
  assert.equal(evaluation.emailCount, 1); // duplicate record did not consume the second slot

  const oldState = emptyContactGuardState();
  oldState.attempts.push({ ...original, at: NOW - 7 * 24 * 60 * 60 * 1000 - 1, outcome: 'inbox' });
  assert.equal(evaluateContactGuard(oldState, repeat, 0, NOW).duplicate, false);
});

test('spam scoring: normal business mail with one or two links is not penalized', () => {
  const normal = scoreContactMessage({
    name: 'Jane Recruiter',
    email: 'jane@company.example',
    subject: 'ERP consulting opportunity',
    message: 'Hello Amro, our team is hiring an ERP consultant. The role is described at https://company.example/jobs/erp and our company profile is https://company.example/about. Would you be available for a call next week?'
  });
  assert.equal(normal.linkCount, 2);
  assert.equal(normal.score, 0);
  assert.ok(normal.score < CONTACT_CHALLENGE_SCORE);
});

test('spam scoring: medium suspicion challenges, obvious link/marketing spam quarantines', () => {
  const medium = scoreContactMessage({
    name: 'Marketer',
    email: 'marketer@example.com',
    subject: 'Growth idea',
    message: 'We can improve your SEO and website ranking. See https://one.example/a https://two.example/b https://three.example/c for details about our offer and pricing today.'
  });
  assert.ok(medium.score >= CONTACT_CHALLENGE_SCORE, JSON.stringify(medium));
  assert.ok(medium.score < CONTACT_SPAM_SCORE, JSON.stringify(medium));

  const spam = scoreContactMessage({
    name: 'SEO Expert https://spam.example',
    email: 'bot@mailinator.com',
    subject: 'Buy backlinks now',
    message: 'Increase your traffic and make money with guest posts and backlinks! https://bit.ly/abc https://tinyurl.com/xyz https://one.example https://two.example https://three.example !!!!!!'
  });
  assert.ok(spam.score >= CONTACT_SPAM_SCORE, JSON.stringify(spam));
  assert.ok(spam.reasons.includes('shortened_link'));
});

test('challenge: correct answer passes and cannot be reused', () => {
  const state = emptyContactGuardState();
  const contentHash = hashes().contentHash;
  const values = [3, 4];
  const issued = issueContactChallenge(SECRET, contentHash, NOW, () => values.shift() || 2, 'challenge-nonce-123456');
  const answer = issued.question.operator === '+' ? issued.question.a + issued.question.b : issued.question.a - issued.question.b;
  const check = verifyContactChallenge(SECRET, issued.token, String(answer), contentHash, state, NOW + 1_000);
  assert.equal(check.status, 'ok');
  recordContactChallengeAttempt(state, check, true, NOW + 1_000);
  assert.equal(verifyContactChallenge(SECRET, issued.token, String(answer), contentHash, state, NOW + 2_000).status, 'reused');
});

test('challenge: wrong, expired, forged, content-mismatched, and exhausted attempts fail', () => {
  const state = emptyContactGuardState();
  const contentHash = hashes().contentHash;
  const values = [8, 3];
  const issued = issueContactChallenge(SECRET, contentHash, NOW, () => values.shift() || 2, 'challenge-nonce-654321');
  const correct = issued.question.operator === '+' ? issued.question.a + issued.question.b : issued.question.a - issued.question.b;

  let check = verifyContactChallenge(SECRET, issued.token, String(correct + 1), contentHash, state, NOW + 1_000);
  assert.equal(check.status, 'wrong');
  assert.equal(recordContactChallengeAttempt(state, check, false, NOW + 1_000), 1);
  check = verifyContactChallenge(SECRET, issued.token, String(correct + 1), contentHash, state, NOW + 2_000);
  assert.equal(recordContactChallengeAttempt(state, check, false, NOW + 2_000), 2);
  check = verifyContactChallenge(SECRET, issued.token, String(correct + 1), contentHash, state, NOW + 3_000);
  assert.equal(recordContactChallengeAttempt(state, check, false, NOW + 3_000), 3);
  assert.equal(verifyContactChallenge(SECRET, issued.token, String(correct), contentHash, state, NOW + 4_000).status, 'exhausted');

  const fresh = issueContactChallenge(SECRET, contentHash, NOW, () => 5, 'challenge-nonce-abcdef');
  const freshAnswer = fresh.question.operator === '+' ? fresh.question.a + fresh.question.b : fresh.question.a - fresh.question.b;
  assert.equal(verifyContactChallenge(SECRET, fresh.token, String(freshAnswer), hashes('203.0.113.99', 'person@example.com', 'ERP role', 'A changed message after the challenge was issued.').contentHash, state, NOW + 1_000).status, 'content_mismatch');
  assert.equal(verifyContactChallenge(SECRET, fresh.token, String(freshAnswer), contentHash, state, NOW + 10 * 60 * 1000 + 1).status, 'expired');
  const [payload, signature] = fresh.token.split('.');
  assert.equal(verifyContactChallenge(SECRET, `${payload}.${signature.slice(0, -2)}xx`, String(freshAnswer), contentHash, state, NOW + 1_000).status, 'invalid');
});

test('notification circuit breaker: at most 5 alerts per hour', () => {
  const state = emptyContactGuardState();
  state.notifications = [NOW - 4_000, NOW - 3_000, NOW - 2_000, NOW - 1_000];
  assert.equal(canSendContactNotification(state, NOW), true);
  state.notifications.push(NOW);
  assert.equal(canSendContactNotification(state, NOW), false);
  assert.equal(canSendContactNotification(state, NOW + 60 * 60 * 1000 + 1), true);
});

test('guard state pruning and normalization keep the file bounded and hash-only', () => {
  const state = emptyContactGuardState();
  state.attempts.push(
    { ...hashes(), at: NOW - 8 * 24 * 60 * 60 * 1000, outcome: 'inbox' },
    { ...hashes('203.0.113.30', 'new@example.com', 'New', 'New message.'), at: NOW, outcome: 'inbox' }
  );
  state.usedFormNonces.push({ hash: 'expired', exp: NOW - 1 }, { hash: 'valid', exp: NOW + 1_000 });
  state.challenges.push({ hash: 'expired', exp: NOW - 1, attempts: 1 });
  state.notifications.push(NOW - 2 * 60 * 60 * 1000, NOW);
  const pruned = pruneContactGuardState(state, NOW);
  assert.equal(pruned.attempts.length, 1);
  assert.deepEqual(pruned.usedFormNonces.map((entry) => entry.hash), ['valid']);
  assert.equal(pruned.challenges.length, 0);
  assert.deepEqual(pruned.notifications, [NOW]);
  assert.ok(!JSON.stringify(pruned).includes('203.0.113'));
  assert.ok(!JSON.stringify(pruned).includes('new@example.com'));
  assert.deepEqual(normalizeContactGuardState('junk', NOW), emptyContactGuardState());
});

test('retention: quarantined spam cannot evict normal inbox messages', () => {
  const messages: Array<{ id: string; status?: string }> = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: `spam-${i}`, status: 'spam' })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `inbox-${i}`, status: 'inbox' })),
    { id: 'legacy' }
  ];
  const retained = retainContactMessages(messages, 3, 2);
  assert.deepEqual(retained.map((m) => m.id), ['spam-0', 'spam-1', 'inbox-0', 'inbox-1', 'inbox-2']);
});
