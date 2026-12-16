import type { AgenticAction } from './execution-types';

export interface CommandSpec {
  file: string;
  args: string[];
  env?: Record<string, string>;
}

export type CommandBuildResult =
  | { ok: true; kind: 'command'; spec: CommandSpec }
  | { ok: true; kind: 'directory-clean'; target: string }
  | { ok: false; error: string; unsupportedPlatform?: boolean };

const STARTUP_APPROVED_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
const STARTUP_DISABLED_HEX = '030000000000000000000000';
const STARTUP_ENABLED_HEX = '020000000000000000000000';

const PRIORITY_CLASS: Record<NonNullable<AgenticAction['priority']>, string> = {
  below_normal: 'BelowNormal',
  normal: 'Normal',
  above_normal: 'AboveNormal',
  high: 'High',
};

function withExeSuffix(target: string): string {
  return /\.exe$/i.test(target) ? target : `${target}.exe`;
}

function withWindowsEnv(extra: Record<string, string>): Record<string, string> {
  return { ...extra, CORTEX_GATEWAY_ACTION: '1' };
}

/**
 * Turns a validated action into a fixed argv command. No user-controlled value
 * is ever interpolated into a script string: process names are passed through
 * child-process environment variables and the executable's own arguments.
 */
export function buildActionCommand(
  action: AgenticAction,
  platform: NodeJS.Platform = process.platform,
): CommandBuildResult {
  if (action.type === 'clean_path') {
    return { ok: true, kind: 'directory-clean', target: action.target };
  }

  if (platform !== 'win32') {
    return {
      ok: false,
      unsupportedPlatform: true,
      error: 'This action is only supported on Windows hosts.',
    };
  }

  switch (action.type) {
    case 'kill_process':
      return {
        ok: true,
        kind: 'command',
        spec: {
          file: 'taskkill.exe',
          args: ['/F', '/IM', withExeSuffix(action.target)],
        },
      };

    case 'set_process_priority': {
      const imageName = action.target.replace(/\.exe$/i, '');
      const script = [
        "$ErrorActionPreference = 'Stop'",
        '$procs = @(Get-Process -Name $env:CORTEX_TARGET -ErrorAction SilentlyContinue)',
        "if ($procs.Count -eq 0) { throw 'No matching process is running.' }",
        '$procs | ForEach-Object { $_.PriorityClass = $env:CORTEX_PRIORITY }',
        "Write-Output ('Set {0} process(es) to {1}' -f $procs.Count, $env:CORTEX_PRIORITY)",
      ].join('; ');
      return {
        ok: true,
        kind: 'command',
        spec: {
          file: 'powershell.exe',
          args: [
            '-NoLogo',
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            script,
          ],
          env: withWindowsEnv({
            CORTEX_TARGET: imageName,
            CORTEX_PRIORITY: PRIORITY_CLASS[action.priority ?? 'below_normal'],
          }),
        },
      };
    }

    case 'disable_startup':
    case 'enable_startup':
      return {
        ok: true,
        kind: 'command',
        spec: {
          file: 'reg.exe',
          args: [
            'add',
            STARTUP_APPROVED_KEY,
            '/v',
            action.target,
            '/t',
            'REG_BINARY',
            '/d',
            action.type === 'disable_startup' ? STARTUP_DISABLED_HEX : STARTUP_ENABLED_HEX,
            '/f',
          ],
        },
      };

    case 'empty_recycle_bin':
      return {
        ok: true,
        kind: 'command',
        spec: {
          file: 'powershell.exe',
          args: [
            '-NoLogo',
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            "$ErrorActionPreference = 'Stop'; Clear-RecycleBin -Force -ErrorAction Stop; Write-Output 'Recycle Bin emptied.'",
          ],
        },
      };

    default:
      return { ok: false, error: 'Action type is not supported by the command builder.' };
  }
}
