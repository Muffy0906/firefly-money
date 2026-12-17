import { beforeEach, describe, expect, it } from 'vitest';
import { agentSeen } from '../app/src/core/api';
import { S } from '../app/src/core/base';

describe('changes made by an AI agent', () => {
  beforeEach(() => { S.dirtyAt = 0; });
  it('mark saved answers out of date, like an edit made here', () => {
    agentSeen(null);                      // no header: agents unused
    expect(S.dirtyAt).toBe(0);
    agentSeen('abc.1');                   // the first answer is only a baseline
    expect(S.dirtyAt).toBe(0);
    agentSeen('abc.1');
    expect(S.dirtyAt).toBe(0);
    agentSeen('abc.2');                   // an agent changed something since
    expect(S.dirtyAt).toBeGreaterThan(0);
    const at = S.dirtyAt;
    agentSeen('abc.2');
    expect(S.dirtyAt).toBe(at);
  });
});
