export interface NewsletterFlowConfig {
  id: string;
  enabled: boolean;
  type: string;
  priority: number;
  primarySenders: string[];
  testSenders: string[];
}

export type SenderType = 'primary' | 'test';

export interface FlowMatch {
  flowId: string;
  flowType: string;
  senderType: SenderType;
}

function normalizeSender(value: string): string {
  return value.trim().toLowerCase();
}

export function parseSenderCsv(csv: string | undefined): string[] {
  if (!csv) {
    return [];
  }

  return csv
    .split(',')
    .map((sender) => normalizeSender(sender))
    .filter((sender) => sender.length > 0);
}

export function extractEmailAddress(from: string | undefined): string | null {
  if (!from) {
    return null;
  }

  const bracketMatch = from.match(/<([^>]+)>/);
  if (bracketMatch?.[1]) {
    return normalizeSender(bracketMatch[1]);
  }

  const emailMatch = from.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (emailMatch?.[0]) {
    return normalizeSender(emailMatch[0]);
  }

  return null;
}

function isDevOrLocal(nodeEnv: string): boolean {
  return nodeEnv === 'development' || nodeEnv === 'local';
}

function sortByPriority(flows: NewsletterFlowConfig[]): NewsletterFlowConfig[] {
  return [...flows].sort((a, b) => a.priority - b.priority);
}

export function resolveNewsletterFlow(
  from: string | undefined,
  nodeEnv: string,
  flows: NewsletterFlowConfig[],
): FlowMatch | null {
  const sender = extractEmailAddress(from);
  if (!sender) {
    return null;
  }

  const canUseTestSenders = isDevOrLocal(nodeEnv);
  for (const flow of sortByPriority(flows)) {
    if (!flow.enabled) {
      continue;
    }

    if (flow.primarySenders.includes(sender)) {
      return {
        flowId: flow.id,
        flowType: flow.type,
        senderType: 'primary',
      };
    }

    if (canUseTestSenders && flow.testSenders.includes(sender)) {
      return {
        flowId: flow.id,
        flowType: flow.type,
        senderType: 'test',
      };
    }
  }

  return null;
}

