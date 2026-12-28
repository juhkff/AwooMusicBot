import assert from 'node:assert/strict';
import test from 'node:test';
import { launchNeteaseForLyrics } from '../electron/netease-lyrics-launcher.ts';

const executable = 'C:\\Program Files\\NetEase\\CloudMusic\\cloudmusic.exe';
const appId = '1F8B0F94.122165AE053F_j2p0p5q0044a6!CLOUDMUSIC';
const player = { processId: 410, parentProcessId: 1, executablePath: executable, commandLine: executable };

function fixture({ initial = [], install = { executable }, confirm = true, openedPort, failProgressLaunch = false } = {}) {
  let processes = initial;
  let confirmed = 0;
  const closed = [];
  const launched = [];
  let activePort = openedPort;
  const runtime = {
    listProcesses: async () => processes,
    closeProcessTrees: async (ids, force) => {
      closed.push({ ids, force });
      if (force) processes = [];
    },
    launch: async (path, args) => {
      launched.push({ path, args });
      if (failProgressLaunch && args.length) throw new Error('测试启动失败');
      activePort = 9400;
    },
    fileExists: path => path === executable,
    wait: async () => {},
    runPowerShell: async script => {
      if (script.includes('[AwooNetEaseActivation]::Start(')) {
        launched.push({ script });
        activePort = 9400;
      }
      return { stdout: JSON.stringify(install) };
    }
  };
  return {
    closed, launched,
    confirmations: () => confirmed,
    replace: value => { processes = value; },
    run: override => launchNeteaseForLyrics({
      port: 9229, runtime,
      probe: async port => activePort === port ? 'ws://localhost' : null,
      pickPort: async () => 9400,
      confirmRestart: async () => { confirmed++; return confirm; },
      ensureAvailable() {},
      ...override
    })
  };
}

test('a usable progress interface keeps the original player running, even on an existing alternate port', async () => {
  const f = fixture({ openedPort: 9451, initial: [{ ...player, commandLine: 'cloudmusic.exe --remote-debugging-port=9451' }] });
  assert.deepEqual(await f.run(), { status: 'ready', port: 9451 });
  assert.equal(f.confirmations(), 0);
  assert.deepEqual(f.closed, []);
  assert.deepEqual(f.launched, []);
});

test('closing requires confirmation, and a later replacement process is left alone', async () => {
  const f = fixture({ initial: [player], confirm: false });
  assert.deepEqual(await f.run(), { status: 'cancelled' });
  assert.deepEqual(f.closed, []);
  const changed = await f.run({ confirmRestart: async () => {
    f.replace([{ ...player, processId: 411 }]);
    return true;
  } });
  assert.equal(changed.status, 'error');
  assert.match(changed.message, /进程已变化/);
  assert.deepEqual(f.closed, []);
});

test('an approved desktop restart closes the original process and uses the selected loopback port', async () => {
  const f = fixture({ initial: [player] });
  assert.deepEqual(await f.run(), { status: 'started', port: 9400 });
  assert.equal(f.confirmations(), 1);
  assert.deepEqual(f.closed, [{ ids: [410], force: false }, { ids: [410], force: true }]);
  assert.deepEqual(f.launched, [{
    path: executable, args: ['--remote-debugging-port=9400', '--remote-debugging-address=127.0.0.1']
  }]);
});

test('a closed Store installation starts by application identity without a restart confirmation', async () => {
  const f = fixture({ install: { appId } });
  assert.deepEqual(await f.run(), { status: 'started', port: 9400 });
  assert.equal(f.confirmations(), 0);
  assert.deepEqual(f.closed, []);
  assert.ok(f.launched[0].script.includes(
    `[AwooNetEaseActivation]::Start('${appId}', '--remote-debugging-port=9400 --remote-debugging-address=127.0.0.1')`
  ));
});

test('if a restart launch fails after closing the player, it attempts to restore normal playback access', async () => {
  const f = fixture({ initial: [player], failProgressLaunch: true });
  const result = await f.run();
  assert.equal(result.status, 'error');
  assert.match(result.message, /测试启动失败/);
  assert.deepEqual(f.launched.at(-1), { path: executable, args: [] });
});
