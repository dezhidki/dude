// Run: node tests/web/errors.test.ts
import assert from 'node:assert';

const { calFail, errText, fullStop, rsvpFail } = await import('../../web/errors.ts');

// an error in the middle of a toast ends in one full stop, whether or not it brought its own
assert.strictEqual(fullStop('server said no'), 'server said no.');
assert.strictEqual(fullStop('Token has been expired or revoked.'), 'Token has been expired or revoked.'); // Google's
assert.strictEqual(fullStop('timed out. \n'), 'timed out.');
assert.strictEqual(fullStop('who is that?'), 'who is that?');
assert.strictEqual(fullStop('no way!'), 'no way!');
console.log('full stop ok');

// what the desktop bridge puts before the mail engine's error goes
assert.strictEqual(errText(new Error("Error invoking remote method 'mail': Error: server said no")), 'server said no');
assert.strictEqual(errText(new Error("Error invoking remote method 'updates': Error: disk full.")), 'disk full.');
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

// a calendar write that failed says which, unless the series was written and only its skips or moves failed after:
// that says so as is, with no fail before it (tidy-d's series changed., and series made.)
assert.strictEqual(calFail('change fail', new Error('server said no')), 'change fail: server said no');
assert.strictEqual(
  calFail(
    'change fail',
    new Error(
      "Error invoking remote method 'mail': Error: series changed. skip or move fail: series has no 2027-05-04.",
    ),
  ),
  'series changed. skip or move fail: series has no 2027-05-04.',
);
assert.strictEqual(
  calFail('series fail', new Error('series made. skip or move fail: fetch failed')),
  'series made. skip or move fail: fetch failed',
);
assert.strictEqual(
  calFail('series fail', new Error('series has no 2027-05-04.')),
  'series fail: series has no 2027-05-04.',
);
// the calendar's sign-in went after the series was written (Microsoft, a 401 on a skip's lookup): both are said
assert.strictEqual(
  errText(new Error('CAL_SIGNIN_NEEDED series changed. skip or move fail: 401 Unauthorized')),
  'calendar sign-in gone. connect again. series changed. skip or move fail: 401 Unauthorized',
);
assert.strictEqual(
  calFail('series fail', new Error('CAL_SIGNIN_NEEDED series made. skip or move fail: 401 Unauthorized')),
  'calendar sign-in gone. connect again. series made. skip or move fail: 401 Unauthorized',
);
console.log('cal fail ok');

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
