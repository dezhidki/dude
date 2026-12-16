// Run: node tests/web/errors.test.ts
import assert from 'node:assert';

const { errText, fullStop, rsvpFail } = await import('../../web/errors.ts');

// an error in the middle of a toast ends in one full stop, whether or not it brought its own
assert.strictEqual(fullStop('server said no'), 'server said no.');
assert.strictEqual(fullStop('Token has been expired or revoked.'), 'Token has been expired or revoked.'); // Google's
assert.strictEqual(fullStop('timed out. \n'), 'timed out.');
assert.strictEqual(fullStop('who is that?'), 'who is that?');
assert.strictEqual(fullStop('no way!'), 'no way!');
console.log('full stop ok');

// what the desktop bridge puts before the mail engine's error goes
assert.strictEqual(errText(new Error("Error invoking remote method 'mail': Error: server said no")), 'server said no');
assert.strictEqual(errText(new Error('server said no')), 'server said no');
assert.strictEqual(errText('offline'), 'offline');
// the calendar's sign-in gone says it is the calendar's: a mail sign-in gone (SIGNIN_NEEDED) shows the bar instead
assert.strictEqual(
  errText(
    new Error("Error invoking remote method 'mail': Error: CAL_SIGNIN_NEEDED Token has been expired or revoked."),
  ),
  'calendar sign-in gone. connect again.',
);
assert.strictEqual(
  errText(new Error('SIGNIN_NEEDED Token has been expired or revoked.')),
  'SIGNIN_NEEDED Token has been expired or revoked.',
);
console.log('err text ok');

// AK8: an rsvp whose answer was lost on the way may have gone: the user checks before sending it again
assert.strictEqual(
  rsvpFail(new Error("Error invoking remote method 'mail': Error: RSVP_LOST fetch failed")),
  'line drop. rsvp maybe went. check calendar first.',
);
assert.strictEqual(
  rsvpFail(new Error('event cancelled. nothing to rsvp.')),
  'rsvp fail: event cancelled. nothing to rsvp.',
);
console.log('rsvp fail ok');
