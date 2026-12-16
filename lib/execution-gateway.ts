import { execFile } from 'node:child_process';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { appendFile, mkdir, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  EXECUTION_ACTIONS,
  EXECUTION_POLICY,
  validateAgenticAction,
  type AgenticAction,
  type ExecutionAuditEntry,
  type ExecutionGatewayHealth,
  type ExecutionResult,
} from './execution-types';
import { buildActionCommand, type CommandSpec } from './execution-commands';
import { AGENT_TOOL_REGISTRY, validateAgentToolCall } from './agent-tools';

export const DEFAULT_EXECUTION_PORT = 4319;
export const MIN_PIN_LENGTH = 8;

const MAX_BODY_BYTES = 32 * 1024;
const MAX_OUTPUT_CHARS = 2000;
const MAX_CLEAN_ENTRIES = 5000;
const COMMAND_TIMEOUT_MS = 10_000;

export interface CommandRunResult {
  success: boolean;
  output: string;
  exitCode: number | null;
}

export type CommandRunner = (
  spec: CommandSpec,
  timeoutMs: number,
) => Promise<CommandRunResult>;

export interface ExecutionGatewayOptions {
  pin?: string;
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  auditLogPath?: string;
  cleanRoot?: string;
  runner?: CommandRunner;
  now?: () => Date;
}

class GatewayHttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncateOutput(value: string): string {
  return value.trim().slice(0, MAX_OUTPUT_CHARS);
}

function sendJson(res: ServerResponse, status: number, payload: unknown, extraHeaders: Record<string, string> = {}): void {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function defaultAuditPath(env: Record<string, string | undefined>): string {
  return env.EXECUTION_AUDIT_LOG?.trim() || path.join(os.homedir(), '.cortexos', 'execution-audit.jsonl');
}

export function defaultRunner(spec: CommandSpec, timeoutMs: number): Promise<CommandRunResult> {
  return new Promise((resolve) => {
    execFile(
      spec.file,
      spec.args,
      {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, ...(spec.env ?? {}) },
      },
      (error, stdout, stderr) => {
        const output = truncateOutput([stdout, stderr].filter(Boolean).join('\n'));
        if (error) {
          const code = typeof error.code === 'number' ? error.code : null;
          const message =
            output ||
            (error.killed
              ? `Command timed out after ${Math.round(timeoutMs / 1000)}s.`
              : error.message);
          resolve({ success: false, output: truncateOutput(message), exitCode: code });
          return;
        }
        resolve({ success: true, output, exitCode: 0 });
      },
    );
  });
}

/**
 * Deletes the contents of one directory while leaving the directory itself in place.
 * Symlinks are removed as links (fs.rm does not follow them), and locked entries are skipped.
 */
export async function cleanDirectoryContents(
  root: string,
  maxEntries = MAX_CLEAN_ENTRIES,
): Promise<{ removed: number; skipped: number; output: string }> {
  let rootReal: string;
  try {
    rootReal = await realpath(root);
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') {
      return { removed: 0, skipped: 0, output: 'Temp directory does not exist; nothing to clean.' };
    }
    throw error;
  }

  let homeReal = path.resolve(os.homedir());
  try {
    homeReal = await realpath(homeReal);
  } catch {
    // Keep the resolved home path when realpath is unavailable.
  }
  if (
    rootReal === path.parse(rootReal).root ||
    rootReal === homeReal ||
    homeReal.startsWith(rootReal + path.sep)
  ) {
    throw new Error('Refusing to clean a filesystem root or a directory that contains the home directory.');
  }

  const entries = await readdir(rootReal);
  let removed = 0;
  let skipped = Math.max(0, entries.length - maxEntries);
  for (const name of entries.slice(0, maxEntries)) {
    try {
      await rm(path.join(rootReal, name), { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
      removed += 1;
    } catch {
      skipped += 1;
    }
  }
  const output =
    skipped > 0
      ? `Removed ${removed} item(s); skipped ${skipped} in-use or protected item(s).`
      : `Removed ${removed} item(s) from the user temp directory.`;
  return { removed, skipped, output };
}

async function appendAudit(auditLogPath: string, entry: ExecutionAuditEntry): Promise<void> {
  try {
    await mkdir(path.dirname(auditLogPath), { recursive: true });
    await appendFile(auditLogPath, `${JSON.stringify(entry)}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {
    console.error('[execution-gateway] Could not write the audit log entry.');
  }
}

export async function readAuditEntries(auditLogPath: string, limit: number): Promise<ExecutionAuditEntry[]> {
  let raw: string;
  try {
    raw = await readFile(auditLogPath, 'utf8');
  } catch {
    return [];
  }
  const entries: ExecutionAuditEntry[] = [];
  const lines = raw.split('\n');
  for (let index = lines.length - 1; index >= 0 && entries.length < limit; index -= 1) {
    const line = lines[index].trim();
    if (!line) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isRecord(parsed) && typeof parsed.actionId === 'string' && typeof parsed.type === 'string') {
        entries.push(parsed as unknown as ExecutionAuditEntry);
      }
    } catch {
      // Skip a corrupt line instead of losing the rest of the audit trail.
    }
  }
  return entries;
}

function pinMatches(provided: string, expected: string): boolean {
  const providedDigest = createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new GatewayHttpError(413, 'payload_too_large', 'Request body exceeds 32 KB.');
    }
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) throw new GatewayHttpError(400, 'invalid_json', 'Request body is empty.');
  try {
    return JSON.parse(text);
  } catch {
    throw new GatewayHttpError(400, 'invalid_json', 'Request body must be valid JSON.');
  }
}

interface GatewayRuntime {
  pin?: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  auditLogPath: string;
  cleanRoot?: string;
  runner: CommandRunner;
  now: () => Date;
}

function pinIsConfigured(pin?: string): pin is string {
  return typeof pin === 'string' && pin.length >= MIN_PIN_LENGTH;
}

async function executeAction(
  runtime: GatewayRuntime,
  action: AgenticAction,
): Promise<{ success: boolean; output: string }> {
  if (action.type === 'clean_path') {
    const root = runtime.cleanRoot ?? os.tmpdir();
    const result = await cleanDirectoryContents(root);
    return { success: result.skipped === 0, output: result.output };
  }

  const built = buildActionCommand(action, runtime.platform);
  if (!built.ok) {
    if (built.unsupportedPlatform) {
      throw new GatewayHttpError(501, 'unsupported_platform', built.error);
    }
    throw new GatewayHttpError(400, 'unsupported_action', built.error);
  }
  if (built.kind !== 'command') {
    throw new GatewayHttpError(400, 'unsupported_action', 'Action dispatch mismatch.');
  }
  const result = await runtime.runner(built.spec, COMMAND_TIMEOUT_MS);
  return { success: result.success, output: truncateOutput(result.output) };
}

async function handleExecute(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: GatewayRuntime,
): Promise<void> {
  if (req.headers.origin) {
    sendJson(res, 403, { error: 'Browser-origin requests are not accepted.', code: 'forbidden_origin' });
    return;
  }
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    sendJson(res, 415, { error: 'Content-Type must be application/json.', code: 'unsupported_media_type' });
    return;
  }

  const body = await readJsonBody(req);
  const validation = validateAgenticAction(isRecord(body) ? body.action : undefined);
  if (!validation.ok) {
    sendJson(res, 400, { error: validation.error, code: 'invalid_action' });
    return;
  }
  const action = validation.value;
  const policy = EXECUTION_POLICY[action.type];

  if (policy.requiresPin) {
    if (!pinIsConfigured(runtime.pin)) {
      sendJson(res, 503, {
        error: `Execution PIN is not configured. Start the gateway with GATEWAY_PIN (at least ${MIN_PIN_LENGTH} characters).`,
        code: 'pin_not_configured',
      });
      return;
    }
    const header = req.headers['x-execution-pin'];
    const provided = typeof header === 'string' ? header : '';
    if (!provided) {
      sendJson(res, 403, { error: 'This action requires the execution PIN.', code: 'pin_required' });
      return;
    }
    if (!pinMatches(provided, runtime.pin)) {
      sendJson(res, 403, { error: 'The execution PIN is incorrect.', code: 'invalid_pin' });
      return;
    }
  }

  if (policy.windowsOnly && runtime.platform !== 'win32') {
    sendJson(res, 501, {
      error: `${policy.label} is only supported on Windows hosts.`,
      code: 'unsupported_platform',
    });
    return;
  }

  const startedAt = performance.now();
  const now = runtime.now();
  let success = false;
  let output: string;
  let status = 200;
  try {
    const executed = await executeAction(runtime, action);
    success = executed.success;
    output = executed.output || (success ? 'Action completed.' : 'Action failed without output.');
  } catch (error) {
    success = false;
    if (error instanceof GatewayHttpError) {
      output = error.message;
      status = error.status;
    } else {
      output = 'Execution failed on the local gateway.';
      status = 500;
    }
  }

  const timestamp = now.toISOString();
  const durationMs = Math.round(performance.now() - startedAt);
  const entry: ExecutionAuditEntry = {
    id: randomUUID(),
    timestamp,
    actionId: action.id,
    type: action.type,
    target: action.target,
    reason: action.reason,
    confidence: action.confidence,
    success,
    output: truncateOutput(output),
    durationMs,
    platform: runtime.platform,
  };
  await appendAudit(runtime.auditLogPath, entry);

  if (status !== 200) {
    sendJson(res, status, {
      error: output,
      code: status === 501 ? 'unsupported_platform' : 'execution_failed',
    });
    return;
  }

  const result: ExecutionResult = {
    actionId: action.id,
    success,
    output: entry.output,
    timestamp,
    durationMs,
    platform: runtime.platform,
  };
  sendJson(res, 200, result);
}

const MAX_AGENT_OUTPUT_CHARS = 4000;
const MAX_AGENT_FILE_CHARS = 256 * 1024;
const MAX_AGENT_TIMEOUT_MS = 30_000;

function truncateAgentOutput(value: string): string {
  return value.trim().slice(0, MAX_AGENT_OUTPUT_CHARS);
}

function requireBrowserSafeRequest(req: IncomingMessage, res: ServerResponse): boolean {
  if (req.headers.origin) {
    sendJson(res, 403, { error: 'Browser-origin requests are not accepted.', code: 'forbidden_origin' });
    return false;
  }
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    sendJson(res, 415, { error: 'Content-Type must be application/json.', code: 'unsupported_media_type' });
    return false;
  }
  return true;
}

function requireExecutionPin(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: GatewayRuntime,
): boolean {
  if (!pinIsConfigured(runtime.pin)) {
    sendJson(res, 503, {
      error: `Execution PIN is not configured. Start the gateway with GATEWAY_PIN (at least ${MIN_PIN_LENGTH} characters).`,
      code: 'pin_not_configured',
    });
    return false;
  }
  const header = req.headers['x-execution-pin'];
  const provided = typeof header === 'string' ? header : '';
  if (!provided) {
    sendJson(res, 403, { error: 'This action requires the execution PIN.', code: 'pin_required' });
    return false;
  }
  if (!pinMatches(provided, runtime.pin)) {
    sendJson(res, 403, { error: 'The execution PIN is incorrect.', code: 'invalid_pin' });
    return false;
  }
  return true;
}

async function handleAgentTool(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: GatewayRuntime,
): Promise<void> {
  if (!requireBrowserSafeRequest(req, res)) return;

  const body = await readJsonBody(req);
  const validation = validateAgentToolCall(
    isRecord(body)
      ? { tool_name: body.tool_name, arguments: body.arguments }
      : { tool_name: undefined, arguments: undefined },
  );
  if (!validation.ok) {
    sendJson(res, validation.code === 'blocked_script' ? 403 : 400, {
      error: validation.error,
      code: validation.code,
    });
    return;
  }

  const { toolName, args } = validation.value;
  const definition = AGENT_TOOL_REGISTRY[toolName];
  if (definition.requiresPin && !requireExecutionPin(req, res, runtime)) return;

  if (definition.windowsOnly && runtime.platform !== 'win32') {
    sendJson(res, 501, {
      error: `${toolName} is only supported on Windows hosts.`,
      code: 'unsupported_platform',
    });
    return;
  }

  const startedAt = performance.now();
  const timestamp = runtime.now().toISOString();
  let success = false;
  let output = '';
  let error: string | undefined;

  try {
    if (toolName === 'execute_powershell' || toolName === 'execute_bash') {
      const script = typeof args.script === 'string' ? args.script : '';
      const requestedTimeout = typeof args.timeout_ms === 'number' ? args.timeout_ms : COMMAND_TIMEOUT_MS;
      const timeoutMs = Math.min(MAX_AGENT_TIMEOUT_MS, Math.max(1000, requestedTimeout));
      const spec: CommandSpec =
        toolName === 'execute_powershell'
          ? {
              file: 'powershell.exe',
              args: ['-NoProfile', '-NonInteractive', '-Command', script],
            }
          : { file: 'bash', args: ['-c', script] };
      const result = await runtime.runner(spec, timeoutMs);
      success = result.success;
      output = truncateAgentOutput(result.output);
      if (!success) {
        error = output || `Command exited with code ${result.exitCode ?? 'unknown'}.`;
      }
    } else if (toolName === 'read_file') {
      const filePath = typeof args.path === 'string' ? args.path : '';
      const contents = await readFile(filePath, { encoding: 'utf8', flag: 'r' });
      success = true;
      output = contents.slice(0, MAX_AGENT_FILE_CHARS);
    } else if (toolName === 'get_system_info') {
      const cpus = os.cpus();
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const info = {
        platform: runtime.platform,
        osRelease: os.release(),
        arch: os.arch(),
        hostname: os.hostname(),
        cpuModel: cpus[0]?.model ?? 'unknown',
        cpuCount: cpus.length,
        totalMemoryGb: Number((totalMem / 1024 ** 3).toFixed(2)),
        freeMemoryGb: Number((freeMem / 1024 ** 3).toFixed(2)),
        uptimeSeconds: Math.round(os.uptime()),
        loadAverage: os.loadavg().map((n) => Number(n.toFixed(2))),
      };
      success = true;
      output = JSON.stringify(info, null, 2);
    }
  } catch (caught) {
    success = false;
    const code = isRecord(caught) && typeof caught.code === 'string' ? caught.code : '';
    if (code === 'ENOENT') {
      error = 'File or executable not found.';
    } else if (code === 'EACCES' || code === 'EPERM') {
      error = 'Permission denied.';
    } else {
      error = caught instanceof Error ? caught.message : 'Tool execution failed.';
    }
    output = truncateAgentOutput(error);
  }

  sendJson(res, 200, {
    success,
    tool_name: toolName,
    output,
    ...(error ? { error } : {}),
    timestamp,
    durationMs: Math.round(performance.now() - startedAt),
    platform: runtime.platform,
  });
}

export function createExecutionGateway(options: ExecutionGatewayOptions = {}): Server {
  const runtime: GatewayRuntime = {
    pin: options.pin?.trim() || undefined,
    platform: options.platform ?? process.platform,
    env: options.env ?? process.env,
    auditLogPath: options.auditLogPath ?? defaultAuditPath(options.env ?? process.env),
    cleanRoot: options.cleanRoot,
    runner: options.runner ?? defaultRunner,
    now: options.now ?? (() => new Date()),
  };

  return createServer((req, res) => {
    void (async () => {
      const method = req.method ?? 'GET';
      let pathname = '/';
      try {
        pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      } catch {
        sendJson(res, 400, { error: 'Invalid request URL.' });
        return;
      }

      try {
        if (pathname === '/api/health') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' });
            return;
          }
          const health: ExecutionGatewayHealth = {
            status: 'ok',
            service: 'cortexos-execution-gateway',
            platform: runtime.platform,
            pinConfigured: pinIsConfigured(runtime.pin),
            actions: EXECUTION_ACTIONS,
          };
          sendJson(res, 200, health);
          return;
        }

        if (pathname === '/api/audit') {
          if (method !== 'GET') {
            sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' });
            return;
          }
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          const rawLimit = Number(url.searchParams.get('limit') ?? '20');
          const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.floor(rawLimit))) : 20;
          const entries = await readAuditEntries(runtime.auditLogPath, limit);
          sendJson(res, 200, { entries });
          return;
        }

        if (pathname === '/api/execute') {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
            return;
          }
          await handleExecute(req, res, runtime);
          return;
        }

        if (pathname === '/api/agent/execute') {
          if (method !== 'POST') {
            sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
            return;
          }
          await handleAgentTool(req, res, runtime);
          return;
        }

        sendJson(res, 404, { error: 'Not found.' });
      } catch (error) {
        if (error instanceof GatewayHttpError) {
          sendJson(res, error.status, { error: error.message, code: error.code });
          return;
        }
        sendJson(res, 500, { error: 'Unexpected execution gateway error.' });
      }
    })();
  });
}

export interface ExecutionGatewaySettings {
  port: number;
  pin?: string;
  auditLogPath: string;
}

export function readGatewaySettings(env: NodeJS.ProcessEnv = process.env): ExecutionGatewaySettings {
  const rawPort = env.EXECUTION_GATEWAY_PORT?.trim() || String(DEFAULT_EXECUTION_PORT);
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('EXECUTION_GATEWAY_PORT must be an integer between 1 and 65535.');
  }
  const pin = env.GATEWAY_PIN?.trim() || undefined;
  if (pin && pin.length < MIN_PIN_LENGTH) {
    throw new Error(`GATEWAY_PIN must be at least ${MIN_PIN_LENGTH} characters when set.`);
  }
  return { port, pin, auditLogPath: defaultAuditPath(env) };
}

export function startExecutionGateway(env: NodeJS.ProcessEnv = process.env): Server {
  const settings = readGatewaySettings(env);
  const server = createExecutionGateway({
    pin: settings.pin,
    env,
    auditLogPath: settings.auditLogPath,
  });
  server.listen(settings.port, '127.0.0.1', () => {
    console.log(`CortexOS execution gateway listening on http://127.0.0.1:${settings.port}`);
    console.log(
      settings.pin
        ? 'PIN-protected actions are enabled.'
        : 'No GATEWAY_PIN set: PIN-protected actions will be refused.',
    );
  });
  return server;
}
