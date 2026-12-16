export const AGENT_TOOL_NAMES = [
  'execute_powershell',
  'execute_bash',
  'read_file',
  'get_system_info',
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

export interface AgentToolDefinition {
  name: AgentToolName;
  description: string;
  parameters: Record<string, unknown>;
  requiresPin: boolean;
  windowsOnly: boolean;
}

export const AGENT_TOOL_REGISTRY: Record<AgentToolName, AgentToolDefinition> = {
  execute_powershell: {
    name: 'execute_powershell',
    description: 'Run a PowerShell script on the local Windows host and return stdout/stderr.',
    parameters: {
      type: 'object',
      properties: {
        script: { type: 'string', description: 'PowerShell command or script to run.' },
        timeout_ms: { type: 'number', description: 'Optional timeout in ms (1000-30000).' },
      },
      required: ['script'],
    },
    requiresPin: true,
    windowsOnly: true,
  },
  execute_bash: {
    name: 'execute_bash',
    description: 'Run a bash script on the local host and return stdout/stderr.',
    parameters: {
      type: 'object',
      properties: {
        script: { type: 'string', description: 'Bash command or script to run.' },
        timeout_ms: { type: 'number', description: 'Optional timeout in ms (1000-30000).' },
      },
      required: ['script'],
    },
    requiresPin: true,
    windowsOnly: false,
  },
  read_file: {
    name: 'read_file',
    description: 'Read the text contents of a local file (first 4000 characters).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path of the file to read.' },
      },
      required: ['path'],
    },
    requiresPin: true,
    windowsOnly: false,
  },
  get_system_info: {
    name: 'get_system_info',
    description: 'Return host telemetry: OS, CPU, memory, uptime and load.',
    parameters: { type: 'object', properties: {} },
    requiresPin: true,
    windowsOnly: false,
  },
};

const SCRIPT_BLOCKLIST: RegExp[] = [
  /rm\s+-rf\s+(\/|\*|~)/i,
  /Remove-Item\s+.*-Recurse.*-Force\s+[A-Za-z]:\\/i,
  /Remove-Item\s+.*-Recurse.*-Force\s+\/(\s|$)/i,
  /Format-Volume/i,
  /Clear-Disk/i,
  /mkfs/i,
  /dd\s+if=/i,
  /:\(\)\s*\{\s*:\|:\s*&\s*\}\s*;\s*:/,
  /shutdown\b/i,
  /Restart-Computer/i,
  /Stop-Computer/i,
  /taskkill\s+\/F\s+\/IM\s+(explorer|csrss|lsass|winlogon|services)\.exe/i,
];

export function isScriptSafe(script: string): boolean {
  return !SCRIPT_BLOCKLIST.some((pattern) => pattern.test(script));
}

export interface ValidatedAgentToolCall {
  toolName: AgentToolName;
  args: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type ToolValidationResult =
  | { ok: true; value: ValidatedAgentToolCall }
  | { ok: false; error: string; code: 'unknown_tool' | 'invalid_arguments' | 'blocked_script' };

const MAX_SCRIPT_CHARS = 4000;
const MAX_PATH_CHARS = 1024;

export function validateAgentToolCall(input: {
  tool_name?: unknown;
  arguments?: unknown;
}): ToolValidationResult {
  const toolName = typeof input.tool_name === 'string' ? input.tool_name.trim() : '';
  if (!AGENT_TOOL_NAMES.includes(toolName as AgentToolName)) {
    return {
      ok: false,
      code: 'unknown_tool',
      error: `Unknown tool "${toolName || '(missing)'}". Use one of: ${AGENT_TOOL_NAMES.join(', ')}.`,
    };
  }
  const name = toolName as AgentToolName;
  const rawArgs = input.arguments === undefined ? {} : input.arguments;
  if (!isRecord(rawArgs)) {
    return { ok: false, code: 'invalid_arguments', error: 'Tool arguments must be a JSON object.' };
  }

  if (name === 'execute_powershell' || name === 'execute_bash') {
    const script = typeof rawArgs.script === 'string' ? rawArgs.script.trim() : '';
    if (!script) {
      return { ok: false, code: 'invalid_arguments', error: 'Tool "script" must be a non-empty string.' };
    }
    if (script.length > MAX_SCRIPT_CHARS) {
      return {
        ok: false,
        code: 'invalid_arguments',
        error: `Script must be ${MAX_SCRIPT_CHARS} characters or fewer.`,
      };
    }
    if (!isScriptSafe(script)) {
      return { ok: false, code: 'blocked_script', error: 'Script blocked by safety blocklist.' };
    }
    const args: Record<string, unknown> = { script };
    if (rawArgs.timeout_ms !== undefined) {
      const timeout = Number(rawArgs.timeout_ms);
      if (!Number.isFinite(timeout)) {
        return { ok: false, code: 'invalid_arguments', error: 'timeout_ms must be a number.' };
      }
      args.timeout_ms = Math.min(30_000, Math.max(1000, Math.floor(timeout)));
    }
    return { ok: true, value: { toolName: name, args } };
  }

  if (name === 'read_file') {
    const filePath = typeof rawArgs.path === 'string' ? rawArgs.path.trim() : '';
    if (!filePath || filePath.length > MAX_PATH_CHARS) {
      return {
        ok: false,
        code: 'invalid_arguments',
        error: 'Tool "path" must be a non-empty string up to 1024 characters.',
      };
    }
    return { ok: true, value: { toolName: name, args: { path: filePath } } };
  }

  return { ok: true, value: { toolName: name, args: {} } };
}
