'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCoordinator, createWorkspaceResolver } = require('../js/workspace-context.js');

test('a stale completion cannot remove the new in-flight request after invalidation', async () => {
  const coordinator = createCoordinator();
  let finishOld, finishNew;
  const args = { userId: 'user-a', key: 'workspace' };
  const old = coordinator.run({ ...args, resolve: () => new Promise(resolve => { finishOld = resolve; }) });
  await Promise.resolve();
  coordinator.invalidate('user-a');
  const current = coordinator.run({ ...args, resolve: () => new Promise(resolve => { finishNew = resolve; }) });
  await Promise.resolve();
  finishOld('old');
  await old;
  const shared = coordinator.run({ ...args, resolve: () => { throw new Error('must share current request'); } });
  assert.equal(shared, current);
  finishNew('new');
  assert.equal(await shared, 'new');
});

test('shares one resolver for the same user and resolution options', async () => {
  const coordinator = createCoordinator();
  let calls = 0;
  const resolve = async () => {
    calls += 1;
    return { membership: { team_id: 'team-a' } };
  };

  const [first, second] = await Promise.all([
    coordinator.run({ userId: 'user-a', key: 'workspace:ensure:0:invite:', resolve }),
    coordinator.run({ userId: 'user-a', key: 'workspace:ensure:0:invite:', resolve }),
  ]);

  assert.equal(calls, 1);
  assert.equal(first.membership.team_id, 'team-a');
  assert.equal(second.membership.team_id, 'team-a');
});

test('does not share resolutions between a user or option set', async () => {
  const coordinator = createCoordinator();
  let calls = 0;
  const resolve = async () => ({ call: ++calls });

  const [first, second, third] = await Promise.all([
    coordinator.run({ userId: 'user-a', key: 'workspace:ensure:0:invite:', resolve }),
    coordinator.run({ userId: 'user-a', key: 'workspace:ensure:1:invite:', resolve }),
    coordinator.run({ userId: 'user-b', key: 'workspace:ensure:0:invite:', resolve }),
  ]);

  assert.deepEqual([first.call, second.call, third.call].sort(), [1, 2, 3]);
});

test('does not retain a completed remote context between independent resolutions', async () => {
  const coordinator = createCoordinator();
  let calls = 0;
  const resolve = async () => ({ call: ++calls });

  const first = await coordinator.run({ userId: 'user-a', key: 'workspace:ensure:0:invite:', resolve });
  const second = await coordinator.run({ userId: 'user-a', key: 'workspace:ensure:0:invite:', resolve });

  assert.equal(first.call, 1);
  assert.equal(second.call, 2);
});

test('invalidates only the requested user while preserving another pending resolution', async () => {
  const coordinator = createCoordinator();
  let releaseA;
  let calls = 0;
  const stale = coordinator.run({
    userId: 'user-a',
    key: 'workspace:ensure:0:invite:',
    resolve: () => new Promise(resolve => { releaseA = () => resolve({ call: ++calls }); }),
  });
  await Promise.resolve();
  const userB = await coordinator.run({
    userId: 'user-b',
    key: 'workspace:ensure:0:invite:',
    resolve: async () => ({ call: ++calls }),
  });
  coordinator.invalidate('user-a');
  const afterInvalidation = await coordinator.run({
    userId: 'user-a',
    key: 'workspace:ensure:0:invite:',
    resolve: async () => ({ call: ++calls }),
  });
  releaseA();
  await stale;

  assert.equal(userB.call, 1);
  assert.equal(afterInvalidation.call, 2);
});

test('keeps the current resolution shared while invalidating another option for the user', async () => {
  const coordinator = createCoordinator();
  let release;
  let calls = 0;
  const current = coordinator.run({
    userId: 'user-a',
    key: 'workspace:ensure:1:invite:token',
    resolve: () => new Promise(resolve => { release = () => resolve({ call: ++calls }); }),
  });
  await Promise.resolve();
  coordinator.invalidate('user-a', 'workspace:ensure:1:invite:token');
  const shared = coordinator.run({
    userId: 'user-a',
    key: 'workspace:ensure:1:invite:token',
    resolve: async () => ({ call: ++calls }),
  });
  release();

  assert.equal((await current).call, 1);
  assert.equal((await shared).call, 1);
});

test('releases a failed resolution so a later retry can run', async () => {
  const coordinator = createCoordinator();
  let calls = 0;
  const fail = async () => { calls += 1; throw new Error('temporary'); };
  const succeed = async () => ({ call: ++calls });

  await assert.rejects(
    coordinator.run({ userId: 'user-a', key: 'workspace:ensure:0:invite:', resolve: fail }),
    /temporary/
  );
  const retried = await coordinator.run({ userId: 'user-a', key: 'workspace:ensure:0:invite:', resolve: succeed });

  assert.equal(retried.call, 2);
});

test('accepts an invitation before reading memberships or creating a workspace', async () => {
  const order = [];
  const resolver = createWorkspaceResolver({
    readContext: async () => {
      order.push('read');
      return {
        membership: { team_id: 'team-invite' },
        memberships: [{ team_id: 'team-invite' }],
      };
    },
    acceptInvitation: async () => {
      order.push('accept');
      return 'team-invite';
    },
    createWorkspace: async () => order.push('create'),
  });

  const context = await resolver.resolve({
    user: { id: 'invitee' },
    ensureWorkspace: true,
    invitationToken: 'invite-token',
  });

  assert.equal(context.membership.team_id, 'team-invite');
  assert.deepEqual(order, ['accept', 'read']);
});

test('creates one workspace for concurrent no-membership resolutions', async () => {
  let reads = 0;
  let creates = 0;
  const resolver = createWorkspaceResolver({
    readContext: async () => {
      reads += 1;
      return reads === 1
        ? { membership: null, memberships: [] }
        : { membership: { team_id: 'team-created' }, memberships: [{ team_id: 'team-created' }] };
    },
    acceptInvitation: async () => null,
    createWorkspace: async () => { creates += 1; },
  });

  const [first, second] = await Promise.all([
    resolver.resolve({ user: { id: 'user-a' }, ensureWorkspace: true }),
    resolver.resolve({ user: { id: 'user-a' }, ensureWorkspace: true }),
  ]);

  assert.equal(creates, 1);
  assert.equal(first.membership.team_id, 'team-created');
  assert.equal(second.membership.team_id, 'team-created');
});

test('invalidating after an account change does not reuse the previous user context', async () => {
  const resolver = createWorkspaceResolver({
    readContext: async ({ user }) => ({ membership: { team_id: `team-${user.id}` }, memberships: [] }),
    acceptInvitation: async () => null,
    createWorkspace: async () => {},
  });

  const first = await resolver.resolve({ user: { id: 'user-a' } });
  resolver.invalidate('user-a');
  const second = await resolver.resolve({ user: { id: 'user-b' } });

  assert.equal(first.membership.team_id, 'team-user-a');
  assert.equal(second.membership.team_id, 'team-user-b');
});
