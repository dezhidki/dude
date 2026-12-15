// Run: node tests/web/errors.test.ts
import assert from 'node:assert';

const { errText, fullStop } = await import('../../web/errors.ts');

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
console.log('err text ok');
