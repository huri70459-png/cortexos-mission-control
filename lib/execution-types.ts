export const AGENTIC_ACTION_TYPES = [
  'kill_process',
  'set_process_priority',
  'disable_startup',
  'enable_startup',
  'clean_path',
  'empty_recycle_bin',
] as const;

export type AgenticActionType = (typeof AGENTIC_ACTION_TYPES)[number];

export type ExecutionRisk = 'standard' | 'elevated' | 'destructive';
export type ExecutionTargetKind = 'process' | 'startup' | 'cleanup-target' | 'none';

export const PROCESS_PRIORITIES = ['below_normal', 'normal', 'above_normal', 'high'] as const;
export type ProcessPriority = (typeof PROCESS_PRIORITIES)[number];

export const CLEAN_PATH_TARGETS = ['user-temp'] as const;
export type CleanPathTarget = (typeof CLEAN_PATH_TARGETS)[number];

export interface AgenticAction {
  id: string;
  type: AgenticActionType;
  target: string;
  reason: string;
  confidence: number;
  priority?: ProcessPriority;
}

export interface ExecutionActionPolicy {
  type: AgenticActionType;
  label: string;
  description: string;
  risk: ExecutionRisk;
  requiresAdmin: boolean;
  requiresPin: boolean;
  targetKind: ExecutionTargetKind;
  windowsOnly: boolean;
}

export const EXECUTION_POLICY: Record<AgenticActionType, ExecutionActionPolicy> = {
  kill_process: {
    type: 'kill_process',
    label: 'End process',
    description: 'Force-closes every process with this executable name.',
    risk: 'elevated',
    requiresAdmin: true,
    requiresPin: true,
    targetKind: 'process',
    windowsOnly: true,
  },
  set_process_priority: {
    type: 'set_process_priority',
    label: 'Set process priority',
    description: 'Changes the scheduling priority of matching processes.',
    risk: 'standard',
    requiresAdmin: false,
    requiresPin: false,
    targetKind: 'process',
    windowsOnly: true,
  },
  disable_startup: {
    type: 'disable_startup',
    label: 'Disable startup app',
    description: 'Disables a per-user startup entry through StartupApproved registry data.',
    risk: 'elevated',
    requiresAdmin: false,
    requiresPin: false,
    targetKind: 'startup',
    windowsOnly: true,
  },
  enable_startup: {
    type: 'enable_startup',
    label: 'Enable startup app',
    description: 'Re-enables a disabled per-user startup entry.',
    risk: 'elevated',
    requiresAdmin: false,
    requiresPin: false,
    targetKind: 'startup',
    windowsOnly: true,
  },
  clean_path: {
    type: 'clean_path',
    label: 'Clean user temp',
    description: 'Removes entries inside the OS user temp directory. Locked items are skipped.',
    risk: 'destructive',
    requiresAdmin: false,
    requiresPin: true,
    targetKind: 'cleanup-target',
    windowsOnly: false,
  },
  empty_recycle_bin: {
    type: 'empty_recycle_bin',
    label: 'Empty Recycle Bin',
    description: 'Permanently deletes everything in the Windows Recycle Bin.',
    risk: 'destructive',
    requiresAdmin: false,
    requiresPin: true,
    targetKind: 'none',
    windowsOnly: true,
  },
};

export const EXECUTION_ACTIONS: ExecutionActionPolicy[] = AGENTIC_ACTION_TYPES.map(
  (type) => EXECUTION_POLICY[type],
);

export interface ExecutionResult {
  actionId: string;
  success: boolean;
  output: string;
  timestamp: string;
  durationMs: number;
  platform: string;
}

export interface ExecutionAuditEntry {
  id: string;
  timestamp: string;
  actionId: string;
  type: AgenticActionType;
  target: string;
  reason: string;
  confidence: number;
  success: boolean;
  output: string;
  durationMs: number;
  platform: string;
}

export interface ExecutionGatewayHealth {
  status: 'ok';
  service: 'cortexos-execution-gateway';
  platform: string;
  pinConfigured: boolean;
  actions: ExecutionActionPolicy[];
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const ACTION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const PROCESS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/;
const STARTUP_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._(){}@-]{0,79}$/;

// Names that must never be terminated or reprioritised by an automated action.
const PROTECTED_PROCESSES = new Set([
  'system',
  'system idle process',
  'registry',
  'memory compression',
  'secure system',
  'smss',
  'smss.exe',
  'csrss',
  'csrss.exe',
  'wininit',
  'wininit.exe',
  'winlogon',
  'winlogon.exe',
  'services',
  'services.exe',
  'lsass',
  'lsass.exe',
  'lsaiso',
  'lsaiso.exe',
  'svchost',
  'svchost.exe',
  'fontdrvhost',
  'fontdrvhost.exe',
  'dwm',
  'dwm.exe',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

export function validateAgenticAction(input: unknown): ValidationResult<AgenticAction> {
  if (!isRecord(input)) return fail('Action must be a JSON object.');

  const id = typeof input.id === 'string' ? input.id.trim() : '';
  if (!ACTION_ID_PATTERN.test(id)) {
    return fail('Action id must be 1-80 characters of letters, digits, ".", "_", ":" or "-".');
  }

  const type = typeof input.type === 'string' ? input.type.trim() : '';
  if (!AGENTIC_ACTION_TYPES.includes(type as AgenticActionType)) {
    return fail(`Action type "${type || '(missing)'}" is not allowed.`);
  }
  const policy = EXECUTION_POLICY[type as AgenticActionType];

  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason) return fail('A short reason is required for the audit log.');
  if (reason.length > 240) return fail('Reason must be 240 characters or fewer.');

  const confidence =
    input.confidence === undefined
      ? 80
      : typeof input.confidence === 'number' && Number.isFinite(input.confidence)
        ? input.confidence
        : NaN;
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 100) {
    return fail('Confidence must be a number between 0 and 100.');
  }

  let target = typeof input.target === 'string' ? input.target.trim() : '';

  if (policy.targetKind === 'process') {
    if (!PROCESS_PATTERN.test(target) || target === '.' || target === '..') {
      return fail(
        'Process target must be a plain executable or process name (letters, digits, spaces, ".", "_", "-").',
      );
    }
    target = target.toLowerCase();
    if (PROTECTED_PROCESSES.has(target)) {
      return fail(`"${target}" is a protected system process and cannot be targeted.`);
    }
  } else if (policy.targetKind === 'startup') {
    if (!STARTUP_PATTERN.test(target) || target === '.' || target === '..') {
      return fail(
        'Startup target must be a registry value name (letters, digits, spaces and ". _ ( ) { } @ -").',
      );
    }
  } else if (policy.targetKind === 'cleanup-target') {
    if (!CLEAN_PATH_TARGETS.includes(target as CleanPathTarget)) {
      return fail(`Cleanup target must be one of: ${CLEAN_PATH_TARGETS.join(', ')}.`);
    }
  } else {
    target = 'recycle-bin';
  }

  const action: AgenticAction = {
    id,
    type: type as AgenticActionType,
    target,
    reason,
    confidence: Math.round(confidence),
  };

  if (type === 'set_process_priority') {
    const priority = input.priority === undefined ? 'below_normal' : input.priority;
    if (!PROCESS_PRIORITIES.includes(priority as ProcessPriority)) {
      return fail(`Priority must be one of: ${PROCESS_PRIORITIES.join(', ')}.`);
    }
    action.priority = priority as ProcessPriority;
  }

  return { ok: true, value: action };
}
