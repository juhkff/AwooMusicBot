import net from 'node:net';
import path from 'node:path';
import { isValidLocalApiPort } from './internal-api-port.ts';
import { probeNeteaseLyricsEndpoint } from './netease-lyrics-timeline.ts';
import { selectNeteaseRootProcessIds, WindowsNeteaseProcessRuntime, type NeteaseProcessInfo } from './netease-update-process.ts';

const STORE_APP_ID = /^1F8B0F94\.122165AE053F_[a-z0-9]+!CLOUDMUSIC$/i;
const STORE_EXECUTABLE = /\\WindowsApps\\1F8B0F94\.122165AE053F_[^\\]+\\/i;

export type NeteaseLyricsLaunchResult =
  | { status: 'ready' | 'started'; port: number }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

interface WindowsLaunchRuntime {
  listProcesses(): Promise<NeteaseProcessInfo[]>;
  closeProcessTrees(ids: number[], force: boolean): Promise<void>;
  launch(executable: string, args: string[]): Promise<void>;
  fileExists(executable: string): boolean;
  wait(milliseconds: number): Promise<void>;
  runPowerShell(script: string, timeout: number): Promise<{ stdout: string }>;
}

const findInstallation = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$app = Get-StartApps -ErrorAction SilentlyContinue |
    Where-Object AppID -Match '^1F8B0F94\.122165AE053F_[a-z0-9]+!CLOUDMUSIC$' | Select-Object -First 1
$candidates = @(
    foreach ($root in @('HKCU:', 'HKLM:')) {
        $key = "$root\Software\Microsoft\Windows\CurrentVersion\App Paths\cloudmusic.exe"
        if (Test-Path -LiteralPath $key) { (Get-Item -LiteralPath $key).GetValue('') }
    }
    foreach ($registry in @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
    )) {
        Get-ItemProperty "$registry\*" -ErrorAction SilentlyContinue |
            Where-Object { $_.InstallLocation -and $_.DisplayName -match '^(网易云音乐|NetEase Cloud Music)' } |
            ForEach-Object { Join-Path $_.InstallLocation 'cloudmusic.exe' }
    }
    foreach ($folder in @($env:ProgramFiles, [Environment]::GetEnvironmentVariable('ProgramFiles(x86)'), $env:LOCALAPPDATA)) {
        if ($folder) { Join-Path $folder 'NetEase\CloudMusic\cloudmusic.exe' }
    }
)
$executable = $candidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) } | Select-Object -First 1
@{ appId = $app.AppID; executable = $executable } | ConvertTo-Json -Compress
`;

const storeActivator = `
using System;
using System.Runtime.InteropServices;
public static class AwooNetEaseActivation {
    [ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IApplicationActivationManager {
        void ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId,
            [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint processId);
    }
    [DllImport("ole32.dll")]
    private static extern int CoCreateInstance(ref Guid clsid, IntPtr outer, uint context, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IApplicationActivationManager manager);
    public static void Start(string appId, string arguments) {
        var clsid = new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C");
        var iid = typeof(IApplicationActivationManager).GUID;
        IApplicationActivationManager manager;
        Marshal.ThrowExceptionForHR(CoCreateInstance(ref clsid, IntPtr.Zero, 4, ref iid, out manager));
        try {
            uint processId;
            manager.ActivateApplication(appId, arguments, 2, out processId);
            if (processId == 0) throw new InvalidOperationException("NetEase did not start.");
        } finally { Marshal.ReleaseComObject(manager); }
    }
}
`;

type LaunchTarget = { appId: string } | { executable: string };

function isPlayerExecutable(executable: unknown): executable is string {
  return typeof executable === 'string' && /^[a-z]:\\/i.test(executable)
    && path.win32.basename(executable).toLowerCase() === 'cloudmusic.exe';
}

async function resolveTarget(runtime: WindowsLaunchRuntime, processes: NeteaseProcessInfo[]): Promise<LaunchTarget> {
  const paths = processes.map(item => item.executablePath);
  const runningExecutable = paths[0];
  if (paths.length && (!isPlayerExecutable(runningExecutable)
    || paths.some(executable => executable.toLowerCase() !== runningExecutable.toLowerCase()))) {
    throw new Error('无法确认网易云进程来自同一个安装目录，请先从托盘退出网易云');
  }
  if (runningExecutable && !STORE_EXECUTABLE.test(runningExecutable) && runtime.fileExists(runningExecutable)) {
    return { executable: runningExecutable };
  }
  const { stdout } = await runtime.runPowerShell(findInstallation, 8000);
  const { appId, executable } = JSON.parse(stdout.replace(/^\uFEFF/, ''));
  if (typeof appId === 'string' && STORE_APP_ID.test(appId)) return { appId };
  if (!runningExecutable && isPlayerExecutable(executable) && !STORE_EXECUTABLE.test(executable)
    && runtime.fileExists(executable)) return { executable };
  throw new Error('未找到可启动的网易云音乐，请确认已安装');
}

function bindLocalPort(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === 'object') resolve(address.port);
        else reject(new Error('无法取得本机进度端口'));
      });
    });
  });
}

async function chooseLocalPort(port: number): Promise<number> {
  try {
    return await bindLocalPort(port);
  } catch (error) {
    if (!['EADDRINUSE', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    return bindLocalPort(0);
  }
}

async function startWindowsPlayer(runtime: WindowsLaunchRuntime, target: LaunchTarget, args: string[]) {
  if ('appId' in target) {
    await runtime.runPowerShell(`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${storeActivator}
'@
[AwooNetEaseActivation]::Start('${target.appId}', '${args.join(' ')}')`, 15000);
  } else {
    await runtime.launch(target.executable, args);
  }
}

export async function launchNeteaseForLyrics({
  port, confirmRestart, ensureAvailable,
  runtime = new WindowsNeteaseProcessRuntime({ currentSessionOnly: true }),
  probe = probeNeteaseLyricsEndpoint, pickPort = chooseLocalPort
}: {
  port: number;
  confirmRestart: () => Promise<boolean>;
  ensureAvailable: () => void;
  runtime?: WindowsLaunchRuntime;
  probe?: (port: number) => Promise<string | null>;
  pickPort?: (port: number) => Promise<number>;
}): Promise<NeteaseLyricsLaunchResult> {
  if (!isValidLocalApiPort(port)) return { status: 'error', message: '网易云本机进度端口无效' };
  try {
    ensureAvailable();
    if (await probe(port)) return { status: 'ready', port };
    const original = await runtime.listProcesses();
    const existingPorts = new Set(original.flatMap(process => {
      const configured = Number(process.commandLine.match(/(?:^|\s)--remote-debugging-port=(\d+)(?=\s|$)/i)?.[1]);
      return isValidLocalApiPort(configured) && configured !== port ? [configured] : [];
    }));
    for (const existingPort of existingPorts) {
      if (await probe(existingPort)) return { status: 'ready', port: existingPort };
    }
    const target = await resolveTarget(runtime, original);
    if (original.length && !await confirmRestart()) return { status: 'cancelled' };
    if (await probe(port)) return { status: 'ready', port };
    const selectedPort = await pickPort(port);
    if (!isValidLocalApiPort(selectedPort)) throw new Error('无法取得可用的本机进度端口');

    const stillOriginal = (process: NeteaseProcessInfo) => original.some(old =>
      old.processId === process.processId && old.executablePath === process.executablePath
      && old.commandLine === process.commandLine);
    const listOriginalProcesses = async () => {
      const running = await runtime.listProcesses();
      if (!running.every(stillOriginal)) throw new Error('网易云进程已变化，请再试一次');
      return running;
    };
    let running = await listOriginalProcesses();
    ensureAvailable();
    for (const force of [false, true]) {
      if (!running.length) break;
      await runtime.closeProcessTrees(selectNeteaseRootProcessIds(running), force);
      for (let i = 0; i < 8 && running.length; i++) {
        await runtime.wait(300);
        running = await listOriginalProcesses();
      }
    }
    if (running.length) throw new Error('网易云仍在后台运行，请从托盘退出后重试');

    const args = [`--remote-debugging-port=${selectedPort}`, '--remote-debugging-address=127.0.0.1'];
    try {
      await startWindowsPlayer(runtime, target, args);
    } catch (error) {
      if (original.length) {
        try {
          if (!(await runtime.listProcesses()).length) await startWindowsPlayer(runtime, target, []);
        } catch {
          // Preserve the original launch error if recovery also fails.
        }
      }
      throw error;
    }
    for (let i = 0; i < 20; i++) {
      if (await probe(selectedPort)) return { status: 'started', port: selectedPort };
      await runtime.wait(400);
    }
    return { status: 'error', message: '网易云已尝试启动，暂未检测到歌词进度接口。请等播放器打开后再试' };
  } catch (error) {
    const reason = error instanceof Error
      ? error.message.replace(/[\r\n]+/g, ' ').replace(/(?:[A-Za-z]:\\|\\\\)[^\r\n"'<>|?*]*/g, '<路径>').slice(0, 160)
      : '未知错误';
    return { status: 'error', message: `启动网易云失败：${reason}` };
  }
}
