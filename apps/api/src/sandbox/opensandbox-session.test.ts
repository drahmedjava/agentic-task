import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOpenSandbox, type OpenSandboxSession } from './opensandbox-session.js';

// Runs against the real OpenSandbox server from docker compose.
describe('OpenSandboxSession', () => {
  let sb: OpenSandboxSession;

  beforeAll(async () => {
    sb = await createOpenSandbox({ metadata: { app: 'agent-workspace-test' } });
  });
  afterAll(async () => {
    await sb?.destroy();
  });

  it('runs commands as the unprivileged node user in /workspace', async () => {
    const r = await sb.run({ command: 'id -u; echo $HOME; pwd' });
    expect(r).toMatchObject({ exitCode: 0, stdout: '1000\n/home/node\n/workspace\n' });
  });

  it('reports exit codes, stderr, env and working directory', async () => {
    expect(await sb.run({ command: 'echo boom >&2; exit 3' })).toMatchObject({ exitCode: 3, stderr: 'boom\n' });
    const r = await sb.run({ command: 'pwd; echo $FOO', workingDirectory: '/tmp', env: { FOO: 'bar' } });
    expect(r.stdout).toBe('/tmp\nbar\n');
  });

  it('truncates output to maxOutputLength and reports the full length', async () => {
    const r = await sb.run({ command: 'printf 0123456789', maxOutputLength: 4 });
    expect(r).toMatchObject({ stdout: '0123', stdoutLength: 10 });
  });

  it('streams spawned output and kills the process', async () => {
    const proc = await sb.spawn({ command: 'for i in 1 2 3 4 5 6 7 8; do echo tick $i; sleep 0.5; done' });
    const reader = proc.stdout.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toBe('tick 1\n');
    await proc.kill();
    const { exitCode } = await proc.wait();
    expect(exitCode).not.toBe(0);
  });

  it('rejects stdin, which execd cannot provide', async () => {
    await expect(sb.spawn({ command: 'cat', stdin: true })).rejects.toThrow(/stdin/);
  });

  it('writes, reads, stats, lists and deletes files with relative paths', async () => {
    await sb.writeTextFile({ path: 'src/a.txt', content: 'one\ntwo\nthree\n' });
    expect(await sb.readTextFile({ path: '/workspace/src/a.txt' })).toBe('one\ntwo\nthree\n');
    expect(await sb.readTextFile({ path: 'src/a.txt', startLine: 2, endLine: 2 })).toBe('two');
    expect(await sb.stat({ path: 'src/a.txt' })).toEqual({ type: 'file', size: 14 });
    expect(await sb.stat({ path: 'src' })).toMatchObject({ type: 'directory' });
    expect(await sb.listDirectory({ path: 'src' })).toEqual([{ name: 'a.txt', type: 'file' }]);

    // The agent (node user) must own and be able to edit what we write.
    expect((await sb.run({ command: 'stat -c %U src src/a.txt && echo ok >> src/a.txt' })).stdout).toBe('node\nnode\n');

    expect(await sb.deleteFile({ path: 'src/a.txt' })).toBe(true);
    expect(await sb.deleteFile({ path: 'src/a.txt' })).toBe(false);
    await expect(sb.deleteFile({ path: 'src' })).rejects.toThrow(/directory/);
  });

  it('returns null for missing files and directories', async () => {
    expect(await sb.readTextFile({ path: 'nope.txt' })).toBeNull();
    expect(await sb.readBinaryFile({ path: 'nope.bin' })).toBeNull();
    expect(await sb.readFile({ path: 'nope.bin' })).toBeNull();
    expect(await sb.stat({ path: 'nope' })).toBeNull();
    expect(await sb.listDirectory({ path: 'nope' })).toBeNull();
  });

  it('round-trips binary files and streams', async () => {
    const bytes = new Uint8Array([0, 255, 1, 254]);
    await sb.writeBinaryFile({ path: 'bin/x', content: bytes });
    expect(await sb.readBinaryFile({ path: 'bin/x' })).toEqual(bytes);
    await sb.writeFile({ path: 'bin/y', content: new Blob([bytes]).stream() });
    expect(new Uint8Array(await new Response(await sb.readFile({ path: 'bin/y' })).arrayBuffer())).toEqual(bytes);
  });

  it('reaches a server inside the sandbox through its port endpoint', async () => {
    const server = await sb.spawn({ command: 'node -e "require(\'http\').createServer((q,s)=>s.end(\'hi\')).listen(8080)"' });
    const { url, headers } = await sb.getPortEndpoint({ port: 8080 });
    let body = '';
    for (let i = 0; i < 30 && body !== 'hi'; i++) {
      body = await fetch(url, { headers }).then((r) => r.text()).catch(() => '');
      if (body !== 'hi') await new Promise((r) => setTimeout(r, 200));
    }
    expect(body).toBe('hi');
    await server.kill();
  });
});
