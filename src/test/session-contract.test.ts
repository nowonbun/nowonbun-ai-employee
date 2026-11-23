import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Store } from '../app/store.ts';
import { createMcpServer } from '../app/server.ts';
import { AdminService } from '../app/admin-service.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../app/server.ts';

test('두 MCP의 신원·안내 및 허용 실무자의 세션 생성/선택/비동기 상태 계약', async () => {
  const store = new Store(':memory:');
  const make = (name: string, role: 'manager' | 'worker') => store.employeeCreate('operator', name, { name, role, responsibility: '테스트', model: 'gpt-6.1-sol', persona: '', skillIds: [], cwd: process.cwd() });
  const manager = make('관리', 'manager'), worker = make('실무', 'worker'), stranger = make('미허용', 'worker');
  store.setCallPermissions(manager.employeeId, [worker.employeeId]);
  store.bindCodexSession(worker.sessionId, randomUUID());
  store.run("UPDATE jobs SET status='completed'");
  const token = store.tokenIssue(manager.employeeId);
  const server = createMcpServer(store);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const call = async (tool: string, args: object = {}, status = 200) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/internal/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ tool, args }) });
    const result = await response.json() as any;
    assert.equal(response.status, status, JSON.stringify(result)); return result;
  };
  try {
    assert.equal((await call('whoami')).employeeId, manager.employeeId);
    const usage = await call('usage');
    assert.ok(usage.tools.some((t: any) => t.name === 'session_create' && t.inputSchema));
    assert.match(usage.completion, /operation_get/);
    const created = await call('session_create', { worker_id: worker.employeeId, idempotency_key: 'new', label: '두번째' });
    assert.deepEqual(await call('session_create', { worker_id: worker.employeeId, idempotency_key: 'new', label: '두번째' }), created);
    store.bindCodexSession(created.sessionId, randomUUID());
    store.run("UPDATE jobs SET status='completed'");
    const listed = await call('session_list', { worker_id: worker.employeeId });
    assert.equal(listed.sessions.length, 2);
    await call('session_list', { worker_id: stranger.employeeId }, 403);
    await call('session_create', { worker_id: stranger.employeeId, idempotency_key: 'denied' }, 403);
    const order = store.workOrderCreate('operator', 'goal', { managerId: manager.employeeId, title: '목표', body: '범위', acceptance: '증거' });
    const input = { worker_id: worker.employeeId, session_id: worker.sessionId, work_order_id: order.workOrderId, idempotency_key: 'old-session', title: '이어가기', goal: '기존 맥락', criteria: [{ id: 'a', label: '증거', weight: 1 }] };
    const delegated = await call('task_delegate', input);
    assert.equal(store.get('jobs', delegated.jobId)?.session_id, worker.sessionId);
    const state = await call('operation_get', { operation_id: delegated.operationId });
    assert.equal(state.jobs[0].status, 'queued');
    await call('task_delegate', { ...input, session_id: created.sessionId }, 409);
    await call('task_delegate', { ...input, idempotency_key: 'foreign', session_id: stranger.sessionId }, 403);
    await call('session_list', { worker_id: 123 }, 400);
    const api = new AdminService(store, { workspaceRoot: process.cwd(), codexHome: process.cwd(), ports: { web: 3000, internalMcp: 3001, adminMcp: 3002 } });
    assert.equal((await api.execute('whoami', {}) as any).role, 'operator');
    assert.ok((await api.execute('usage', { tool: 'whoami' }) as any));
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); store.close(); }
});

test('재시작 후 같은 Codex 세션·요청 이력·Operation/Job 상태가 보존된다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'session-persist-'));
  let store = new Store(join(dir, 'db.sqlite'));
  try {
    const employee = store.employeeCreate('operator', 'persist', { name: '지속 관리자', role: 'manager', responsibility: '보존', model: 'gpt-6.1-sol', persona: '', skillIds: [], cwd: dir });
    const codexId = randomUUID();
    store.bindCodexSession(employee.sessionId, codexId);
    store.run("UPDATE jobs SET status='completed'");
    const message = store.sessionMessage('operator', 'same-key', employee.sessionId, '기억할 방향 지침');
    store.close();
    store = new Store(join(dir, 'db.sqlite'));
    assert.equal(store.get('sessions', employee.sessionId)?.codex_id, codexId);
    assert.deepEqual(store.sessionMessage('operator', 'same-key', employee.sessionId, '기억할 방향 지침'), message);
    assert.equal(store.eventsForSession(employee.sessionId).filter(e => e.content === '기억할 방향 지침').length, 1);
    const job = store.claimJob()!; assert.equal(job.id, message.jobId);
    const runId = store.startRun(job, 'gpt-6.1-sol');
    store.close(); store = new Store(join(dir, 'db.sqlite'));
    assert.equal(store.recoverInterrupted(), 1);
    assert.equal(store.get('jobs', message.jobId)?.status, 'needs_attention');
    assert.equal(store.get('runs', runId)?.status, 'execution_unknown');
    assert.equal(store.claimJob(), null);
    assert.equal(store.get('sessions', employee.sessionId)?.codex_id, codexId);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('웹 면담 적용은 인증·멱등 키가 필요하며 확정 지침만 업무 이력에 기록한다', async () => {
  const store = new Store(':memory:');
  const employee = store.employeeCreate('operator', 'web', { name: '웹 관리자', role: 'manager', responsibility: '검증', model: 'gpt-6.1-sol', persona: '', skillIds: [], cwd: process.cwd() });
  store.bindCodexSession(employee.sessionId, randomUUID());
  store.run("UPDATE jobs SET status='completed'");
  const interview = store.interviewCreate(employee.employeeId, '튜닝');
  store.interviewMessage(String(interview.id), 'operator', '자동으로 공유되면 안 되는 상담 본문');
  const token = 'test-web-session-contract-token';
  const server = createServer(store, { operatorToken: token, publicDir: process.cwd(), workspaceRoot: process.cwd() });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}/api/interviews/${interview.id}/apply`;
  const post = (headers: Record<string, string>) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ direction: '사용자가 확정한 지침만 공유' }) });
  try {
    assert.equal((await post({})).status, 401);
    assert.equal((await post({ authorization: `Bearer ${token}` })).status, 400);
    const headers = { authorization: `Bearer ${token}`, 'idempotency-key': 'web-apply' };
    const response = await post(headers); assert.equal(response.status, 202);
    const result = await response.json();
    assert.deepEqual(await (await post(headers)).json(), result);
    const contents = store.eventsForSession(employee.sessionId).map(e => String(e.content)).join('\n');
    assert.match(contents, /사용자가 확정한 지침만 공유/);
    assert.ok(!contents.includes('자동으로 공유되면 안 되는 상담 본문'));
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); store.close(); }
});

test('운영자가 확정한 면담 지침은 같은 업무 세션에 멱등적으로 전달된다', async () => {
  const store = new Store(':memory:');
  try {
    const employee = store.employeeCreate('operator', 'm', { name: '관리', role: 'manager', responsibility: '테스트', model: 'gpt-6.1-sol', persona: '', skillIds: [], cwd: process.cwd() });
    store.bindCodexSession(employee.sessionId, randomUUID());
    store.run("UPDATE jobs SET status='completed'");
    const interview = store.interviewCreate(employee.employeeId, '목표 튜닝');
    const api = new AdminService(store, { workspaceRoot: process.cwd(), codexHome: process.cwd(), ports: { web: 3000, internalMcp: 3001, adminMcp: 3002 } });
    const input = { interviewId: interview.id, direction: '속도보다 검증 근거를 우선한다', idempotencyKey: 'apply' };
    const result = await api.execute('interview_apply', input) as any;
    assert.deepEqual(await api.execute('interview_apply', input), result);
    const job = store.get('jobs', result.result.jobId)!;
    assert.equal(job.session_id, employee.sessionId);
    assert.match(String(job.prompt), /속도보다 검증 근거/);
    assert.ok(store.eventsForSession(employee.sessionId).some(e => String(e.content).includes('속도보다 검증 근거')));
    const queued = await api.execute('session_message', { sessionId: employee.sessionId, body: '진행 상황', idempotencyKey: 'message' }) as any;
    assert.equal(store.get('jobs', queued.result.jobId)?.session_id, employee.sessionId);
    const interviewSession = String(interview.session_id);
    await assert.rejects(api.execute('session_message', { sessionId: interviewSession, body: '업무 우회', idempotencyKey: 'bad' }), /FORBIDDEN/);
  } finally { store.close(); }
});
