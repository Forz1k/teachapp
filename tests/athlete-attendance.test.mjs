import test from 'node:test';
import assert from 'node:assert/strict';
import {athleteProjection} from '../server/workspace-policy.mjs';

test('attendance projection keeps legacy schedules and exposes only recorded attendance', () => {
  const session = {id:'s1', date:'2026-11-30', time:'16:00', title:'Тренировка'};
  for (const attendance of [undefined, 'present', 'absent', 'private-note']) {
    const {schedule} = athleteProjection({id:'a1', schedule:[{...session, attendance, privateNote:'hidden'}]});
    const expected = ['present','absent'].includes(attendance) ? {...session, attendance} : session;
    assert.deepEqual(schedule, [expected]);
  }
});
