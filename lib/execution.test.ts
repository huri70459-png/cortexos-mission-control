import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  buildActionCommand,
  type CommandSpec,
} from './execution-commands';
import {
  cleanDirectoryContents,
  createExecutionGateway,
  readAuditEntries,
  type CommandRunResult,
  type ExecutionGatewayOptions,
} from './execution-gateway';
import {
  EXECUTION_POLICY,
  validateAgenticAction,
  type AgenticAction,
} from './execution-types';

function action(overrides: Partial<AgenticAction> = {}): AgenticAction {
  return {
    id: 'ui-test-1',
    type: 'kill_process',
    target: 'chrome.exe',
    reason: 'Operator confirmed the end-process action.',
    confidence: 100,
    ...overrides,
  };
}

function isValidationError(result: ReturnType<typeof validateAgenticAction>): boolean {
  return result.ok === false;
}

interface TestGateway {
  base: string;
  server: Server;
  close: () => Promise<void>;
}

async function startGateway(options: ExecutionGatewayOptions): Promise<TestGateway> {
  const server = createExecutionGateway(options);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Gateway did not bind a TCP port.');
  return {
    base: `http://127.0.0.1:${address.port}`,
    server,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function exists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

test('action validation accepts shaped actions and rejects injection attempts', () => {
  const valid = validateAgenticAction(action());
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.value.target, 'chrome.exe');

  const clean = validateAgenticAction(
    action({ type: 'clean_path', target: 'user-temp', requiresAdmin: true } as Partial<AgenticAction>),
  );
  assert.equal(clean.ok, true);
  if (clean.ok) {
    assert.equal(clean.value.target, 'user-temp');
    assert.equal('requiresAdmin' in clean.value, false);
  }

  const recycle = validateAgenticAction(action({ type: 'empty_recycle_bin', target: 'anything' }));
  assert.equal(recycle.ok, true);
  if (recycle.ok) assert.equal(recycle.value.target, 'recycle-bin');

  const rejected: Array<Partial<AgenticAction> & { priority?: string }> = [
    { target: 'chrome.exe & calc.exe' },
    { target: '..\\chrome.exe' },
    { target: 'lsass.exe' },
    { type: 'run_shell' as AgenticAction['type'], target: 'whoami' },
    { type: 'clean_path', target: 'C:\\Users' },
    { type: 'clean_path', target: 'user-temp/../..' },
    { type: 'disable_startup', target: 'Steam\\..\\Run' },
    { type: 'set_process_priority', priority: 'realtime' as AgenticAction['priority'] },
    { id: 'bad id with spaces' },
    { reason: '   ' },
    { confidence: 150 },
  ];
  for (const overrides of rejected) {
    assert.equal(isValidationError(validateAgenticAction(action(overrides))), true, JSON.stringify(overrides));
  }

  assert.equal(EXECUTION_POLICY.kill_process.requiresPin, true);
  assert.equal(EXECUTION_POLICY.set_process_priority.requiresPin, false);
});

test('command builder uses fixed argv and passes process names through environment variables', () => {
  const kill = buildActionCommand(action({ target: 'chrome' }), 'win32');
  assert.equal(kill.ok, true);
  if (kill.ok && kill.kind === 'command') {
    assert.equal(kill.spec.file, 'taskkill.exe');
    assert.deepEqual(kill.spec.args, ['/F', '/IM', 'chrome.exe']);
  }

  const priority = buildActionCommand(
    action({ type: 'set_process_priority', target: 'chrome.exe', priority: 'below_normal' }),
    'win32',
  );
  assert.equal(priority.ok, true);
  if (priority.ok && priority.kind === 'command') {
    assert.equal(priority.spec.file, 'powershell.exe');
    assert.equal(priority.spec.env?.CORTEX_TARGET, 'chrome');
    assert.equal(priority.spec.env?.CORTEX_PRIORITY, 'BelowNormal');
    assert.equal(priority.spec.args.join(' ').includes('chrome'), false);
  }

  const startup = buildActionCommand(
    action({ type: 'disable_startup', target: 'Steam Client' }),
    'win32',
  );
  assert.equal(startup.ok, true);
  if (startup.ok && startup.kind === 'command') {
    assert.equal(startup.spec.file, 'reg.exe');
    assert.ok(startup.spec.args.includes('Steam Client'));
    assert.ok(startup.spec.args.includes('030000000000000000000000'));
    assert.equal(startup.spec.args.some((arg) => arg.includes(';')), false);
  }

  const linuxKill = buildActionCommand(action(), 'linux');
  assert.equal(linuxKill.ok, false);
  if (!linuxKill.ok) assert.equal(linuxKill.unsupportedPlatform, true);

  const clean = buildActionCommand(action({ type: 'clean_path', target: 'user-temp' }), 'linux');
  assert.equal(clean.ok, true);
  if (clean.ok) assert.equal(clean.kind, 'directory-clean');
});

test('cleanDirectoryContents removes only entries inside the root, leaving symlink targets intact', async () => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), 'cortexos-clean-test-'));
  const root = path.join(sandbox, 'target');
  const outside = path.join(sandbox, 'outside');
  try {
    await mkdir(path.join(root, 'nested'), { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(path.join(root, 'nested', 'temp.log'), 'temporary');
    await writeFile(path.join(outside, 'keep.txt'), 'keep me');
    await symlink(outside, path.join(root, 'outside-link'), 'dir');

    const result = await cleanDirectoryContents(root);
    assert.equal(result.removed, 2);
    assert.equal(result.skipped, 0);
    assert.equal(await exists(root), true);
    assert.equal(await exists(path.join(root, 'nested')), false);
    assert.equal(await exists(path.join(root, 'outside-link')), false);
    assert.equal(await readFile(path.join(outside, 'keep.txt'), 'utf8'), 'keep me');

    await assert.rejects(cleanDirectoryContents(path.parse(root).root), /Refusing to clean/);
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test('gateway enforces origin, content type, PIN, and writes an audit trail without the PIN', async () => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), 'cortexos-gateway-test-'));
  const auditLogPath = path.join(sandbox, 'audit', 'execution.jsonl');
  const calls: CommandSpec[] = [];
  const runner = async (spec: CommandSpec): Promise<CommandRunResult> => {
    calls.push(spec);
    return { success: true, output: 'SUCCESS: terminated process.', exitCode: 0 };
  };
  const pin = 'fixture-gateway-pin-123';
  const gateway = await startGateway({
    pin,
    platform: 'win32',
    env: {},
    auditLogPath,
    runner,
    now: () => new Date('2026-12-16T12:00:00.000Z'),
  });

  try {
    const healthRes = await fetch(`${gateway.base}/api/health`);
    const health = (await healthRes.json()) as {
      service: string;
      pinConfigured: boolean;
      actions: unknown[];
    };
    assert.equal(healthRes.status, 200);
    assert.equal(health.service, 'cortexos-execution-gateway');
    assert.equal(health.pinConfigured, true);
    assert.equal(health.actions.length, 6);

    const body = JSON.stringify({ action: action() });
    const wrongType = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body,
    });
    assert.equal(wrongType.status, 415);

    const browserOrigin = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body,
    });
    assert.equal(browserOrigin.status, 403);

    const invalid = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: action({ target: 'chrome.exe && calc.exe' }) }),
    });
    assert.equal(invalid.status, 400);

    const missingPin = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    assert.equal(missingPin.status, 403);
    assert.equal(((await missingPin.json()) as { code: string }).code, 'pin_required');

    const wrongPin = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Execution-Pin': 'wrong-pin-value' },
      body,
    });
    assert.equal(wrongPin.status, 403);
    assert.equal(((await wrongPin.json()) as { code: string }).code, 'invalid_pin');
    assert.equal(calls.length, 0);

    const executed = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Execution-Pin': pin },
      body,
    });
    const result = (await executed.json()) as { success: boolean; output: string; actionId: string };
    assert.equal(executed.status, 200);
    assert.equal(result.success, true);
    assert.equal(result.actionId, 'ui-test-1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].file, 'taskkill.exe');
    assert.deepEqual(calls[0].args, ['/F', '/IM', 'chrome.exe']);

    const priority = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: action({ id: 'ui-test-2', type: 'set_process_priority', target: 'chrome.exe' }),
      }),
    });
    assert.equal(priority.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].env?.CORTEX_PRIORITY, 'BelowNormal');

    const auditRes = await fetch(`${gateway.base}/api/audit?limit=1`);
    const audit = (await auditRes.json()) as {
      entries: Array<{ actionId: string; type: string; success: boolean }>;
    };
    assert.equal(audit.entries.length, 1);
    assert.equal(audit.entries[0].actionId, 'ui-test-2');

    const allEntries = await readAuditEntries(auditLogPath, 10);
    assert.equal(allEntries.length, 2);
    assert.equal(allEntries[0].actionId, 'ui-test-2');
    const rawAudit = await readFile(auditLogPath, 'utf8');
    assert.equal(rawAudit.includes(pin), false);
    assert.equal(rawAudit.trim().split('\n').length, 2);
  } finally {
    await gateway.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test('gateway executes clean_path against the configured root and persists the result', async () => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), 'cortexos-gateway-clean-'));
  const cleanRoot = path.join(sandbox, 'temp-root');
  const auditLogPath = path.join(sandbox, 'audit.jsonl');
  const pin = 'fixture-clean-pin-123';
  await mkdir(path.join(cleanRoot, 'cache'), { recursive: true });
  await writeFile(path.join(cleanRoot, 'cache', 'old.tmp'), 'stale');
  const canonicalRoot = await realpath(cleanRoot);

  const gateway = await startGateway({
    pin,
    platform: 'linux',
    env: {},
    auditLogPath,
    cleanRoot: canonicalRoot,
  });
  try {
    const res = await fetch(`${gateway.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Execution-Pin': pin },
      body: JSON.stringify({
        action: action({
          id: 'ui-clean-1',
          type: 'clean_path',
          target: 'user-temp',
          reason: 'Operator confirmed clearing the temp directory.',
        }),
      }),
    });
    const result = (await res.json()) as { success: boolean; output: string };
    assert.equal(res.status, 200);
    assert.equal(result.success, true);
    assert.match(result.output, /Removed 1 item/);
    assert.equal(await exists(path.join(cleanRoot, 'cache')), false);
    assert.equal(await exists(cleanRoot), true);

    const entries = await readAuditEntries(auditLogPath, 5);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].type, 'clean_path');
    assert.equal(entries[0].success, true);
  } finally {
    await gateway.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test('gateway refuses protected actions without a configured PIN and Windows-only actions off Windows', async () => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), 'cortexos-gateway-nopin-'));
  const auditLogPath = path.join(sandbox, 'audit.jsonl');
  let calls = 0;
  const runner = async (): Promise<CommandRunResult> => {
    calls += 1;
    return { success: true, output: 'ran', exitCode: 0 };
  };
  const noPin = await startGateway({
    platform: 'win32',
    env: {},
    auditLogPath,
    runner,
  });
  try {
    const res = await fetch(`${noPin.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Execution-Pin': 'anything-long-enough' },
      body: JSON.stringify({ action: action() }),
    });
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { code: string }).code, 'pin_not_configured');
    assert.equal(calls, 0);
  } finally {
    await noPin.close();
  }

  const linux = await startGateway({
    pin: 'fixture-linux-pin-123',
    platform: 'linux',
    env: {},
    auditLogPath: path.join(sandbox, 'linux-audit.jsonl'),
    runner,
  });
  try {
    const res = await fetch(`${linux.base}/api/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Execution-Pin': 'fixture-linux-pin-123' },
      body: JSON.stringify({ action: action() }),
    });
    assert.equal(res.status, 501);
    assert.equal(((await res.json()) as { code: string }).code, 'unsupported_platform');
    assert.equal(calls, 0);
  } finally {
    await linux.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});

test('agent endpoint enforces PIN, blocks destructive scripts and runs read_file/system info', async () => {
  const sandbox = await mkdtemp(path.join(os.tmpdir(), 'cortexos-agent-'));
  const sampleFile = path.join(sandbox, 'note.txt');
  await writeFile(sampleFile, 'hello from disk', 'utf8');
  const auditLogPath = path.join(sandbox, 'audit.jsonl');
  const specs: CommandSpec[] = [];
  const runner = async (spec: CommandSpec): Promise<CommandRunResult> => {
    specs.push(spec);
    return { success: true, output: 'tool output', exitCode: 0 };
  };
  const gateway = await startGateway({
    pin: 'fixture-agent-pin-123',
    platform: 'linux',
    env: {},
    auditLogPath,
    runner,
  });
  try {
    const post = (body: unknown, pin?: string) =>
      fetch(`${gateway.base}/api/agent/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pin ? { 'X-Execution-Pin': pin } : {}),
        },
        body: JSON.stringify(body),
      });

    const noPin = await post({ tool_name: 'get_system_info', arguments: {} });
    assert.equal(noPin.status, 403);
    assert.equal(((await noPin.json()) as { code: string }).code, 'pin_required');

    const blocked = await post(
      { tool_name: 'execute_bash', arguments: { script: 'rm -rf /' } },
      'fixture-agent-pin-123',
    );
    assert.equal(blocked.status, 403);
    assert.equal(((await blocked.json()) as { code: string }).code, 'blocked_script');
    assert.equal(specs.length, 0);

    const unknown = await post({ tool_name: 'execute_cmd', arguments: {} }, 'fixture-agent-pin-123');
    assert.equal(unknown.status, 400);

    const powershell = await post(
      { tool_name: 'execute_powershell', arguments: { script: 'Get-Date' } },
      'fixture-agent-pin-123',
    );
    assert.equal(powershell.status, 501);
    assert.equal(specs.length, 0);

    const bash = await post(
      { tool_name: 'execute_bash', arguments: { script: 'echo hi', timeout_ms: 999999 } },
      'fixture-agent-pin-123',
    );
    assert.equal(bash.status, 200);
    const bashBody = (await bash.json()) as { success: boolean; output: string };
    assert.equal(bashBody.success, true);
    assert.equal(bashBody.output, 'tool output');
    assert.equal(specs[0].file, 'bash');

    const read = await post(
      { tool_name: 'read_file', arguments: { path: sampleFile } },
      'fixture-agent-pin-123',
    );
    const readBody = (await read.json()) as { success: boolean; output: string };
    assert.equal(read.status, 200);
    assert.equal(readBody.success, true);
    assert.equal(readBody.output, 'hello from disk');

    const missing = await post(
      { tool_name: 'read_file', arguments: { path: path.join(sandbox, 'missing.txt') } },
      'fixture-agent-pin-123',
    );
    const missingBody = (await missing.json()) as { success: boolean; error: string };
    assert.equal(missing.status, 200);
    assert.equal(missingBody.success, false);
    assert.match(missingBody.error, /not found/i);

    const info = await post({ tool_name: 'get_system_info', arguments: {} }, 'fixture-agent-pin-123');
    const infoBody = (await info.json()) as { success: boolean; output: string };
    assert.equal(info.status, 200);
    assert.equal(infoBody.success, true);
    const parsed = JSON.parse(infoBody.output) as { platform: string; cpuCount: number };
    assert.equal(parsed.platform, 'linux');
    assert.ok(parsed.cpuCount >= 1);
  } finally {
    await gateway.close();
    await rm(sandbox, { recursive: true, force: true });
  }
});
