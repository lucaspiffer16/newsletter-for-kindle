import {
  extractEmailAddress,
  resolveNewsletterFlow,
  type NewsletterFlowConfig,
} from './flow-router';

describe('flow-router', () => {
  const caveiraFlow: NewsletterFlowConfig = {
    id: 'caveiratech',
    enabled: true,
    type: 'caveiratech',
    priority: 10,
    primarySenders: ['newsletter@caveiratech.com'],
    testSenders: ['sender@example.com'],
  };

  it('extracts sender from From header', () => {
    expect(
      extractEmailAddress('CaveiraTech Newsletter <newsletter@caveiratech.com>'),
    ).toBe('newsletter@caveiratech.com');
  });

  it('matches primary sender', () => {
    const match = resolveNewsletterFlow(
      'newsletter@caveiratech.com',
      'production',
      [caveiraFlow],
    );

    expect(match).toEqual({
      flowId: 'caveiratech',
      flowType: 'caveiratech',
      senderType: 'primary',
    });
  });

  it('matches test sender in development/local only', () => {
    expect(
      resolveNewsletterFlow('sender@example.com', 'development', [caveiraFlow]),
    ).toEqual({
      flowId: 'caveiratech',
      flowType: 'caveiratech',
      senderType: 'test',
    });
    expect(
      resolveNewsletterFlow('sender@example.com', 'production', [caveiraFlow]),
    ).toBeNull();
  });

  it('uses first match by priority when sender overlaps', () => {
    const lowerPriorityFlow: NewsletterFlowConfig = {
      ...caveiraFlow,
      id: 'fallback',
      type: 'caveiratech',
      priority: 100,
      primarySenders: ['newsletter@caveiratech.com'],
      testSenders: [],
    };

    const match = resolveNewsletterFlow(
      'newsletter@caveiratech.com',
      'production',
      [lowerPriorityFlow, caveiraFlow],
    );

    expect(match?.flowId).toBe('caveiratech');
  });

  it('returns null for unknown sender', () => {
    expect(
      resolveNewsletterFlow('unknown@example.com', 'development', [caveiraFlow]),
    ).toBeNull();
  });
});
