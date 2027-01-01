// Run: node tests/desktop/notesync.test.ts
// decide() is the spec's table, one row per line; pairMoves() pairs a gone path with a new one by hash.
import assert from 'node:assert';
import { decide, pairMoves } from '../../desktop/notepass.ts';

const L = { mtime: 1000, size: 5 };
const R = { mtime: 2000, size: 5 };
const L2 = { mtime: 2000, size: 5 };
const R2 = { mtime: 3000, size: 5 };
const S = { local: L, remote: R, hash: 'h' };

assert.equal(decide(undefined, L, undefined), 'upload');
assert.equal(decide(undefined, undefined, R), 'download');
assert.equal(decide(undefined, L, R), 'compare');
assert.equal(decide(S, L, R), 'none');
assert.equal(decide(S, L2, R), 'upload');
assert.equal(decide(S, L, R2), 'download');
assert.equal(decide(S, L2, R2), 'compare');
assert.equal(decide(S, undefined, R), 'trashRemote');
assert.equal(decide(S, undefined, R2), 'download');
assert.equal(decide(S, L, undefined), 'trashLocal');
assert.equal(decide(S, L2, undefined), 'upload');
assert.equal(decide(S, undefined, undefined), 'forget');
assert.equal(decide(S, { mtime: 1000, size: 6 }, R), 'upload'); // size alone counts
assert.equal(decide(S, L, { mtime: 2000, size: 6 }), 'download');

assert.deepEqual(pairMoves('local', [{ path: 'a/x.md', hash: 'h' }], [{ path: 'b/x.md', hash: 'h' }]), [
  { side: 'local', from: 'a/x.md', to: 'b/x.md' },
]);
assert.deepEqual(pairMoves('local', [{ path: 'a/x.md', hash: 'h' }], [{ path: 'b/x.md', hash: 'g' }]), []);
assert.deepEqual(
  pairMoves(
    'remote',
    [
      { path: 'a/x.md', hash: 'h' },
      { path: 'a/y.md', hash: 'h' },
    ],
    [
      { path: 'b/y.md', hash: 'h' },
      { path: 'b/x.md', hash: 'h' },
    ],
  ),
  [
    { side: 'remote', from: 'a/x.md', to: 'b/x.md' },
    { side: 'remote', from: 'a/y.md', to: 'b/y.md' },
  ],
);
// an empty note and an empty picture hash alike: a move never turns one into the other
assert.deepEqual(pairMoves('local', [{ path: 'Plan.md', hash: 'h' }], [{ path: 'Plan.png', hash: 'h' }]), []);
assert.deepEqual(
  pairMoves(
    'remote',
    [{ path: 'Plan.png', hash: 'h' }],
    [
      { path: 'New.md', hash: 'h' },
      { path: 'Pic.PNG', hash: 'h' },
    ],
  ),
  [{ side: 'remote', from: 'Plan.png', to: 'Pic.PNG' }],
);
// no basename match: path order, each path once
assert.deepEqual(
  pairMoves(
    'local',
    [
      { path: 'b.md', hash: 'h' },
      { path: 'a.md', hash: 'h' },
    ],
    [
      { path: 'd.md', hash: 'h' },
      { path: 'c.md', hash: 'h' },
      { path: 'e.md', hash: 'h' },
    ],
  ),
  [
    { side: 'local', from: 'a.md', to: 'c.md' },
    { side: 'local', from: 'b.md', to: 'd.md' },
  ],
);
