// 명시적 opt-in 전에는 실제 CLI·로그인·네트워크를 사용하지 않는다.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../dist/store.js';
import { Runner } from '../dist/runner.js';
import { createMcpServer } from '../dist/server.js';
import { resolveCodexBin } from '../dist/runtime-config.js';

if (process.env.AI_EMPLOYEE_LIVE_TEST !== '1') throw new Error('실제 모델 사용량·Codex 홈 세션 기록 생성을 승인한 뒤 AI_EMPLOYEE_LIVE_TEST=1을 지정하세요.');
const model = process.env.CODEX_LIVE_MODEL;
if (!model) throw new Error('model/list로 확인한 모델을 CODEX_LIVE_MODEL에 명시하세요.');
const project = fileURLToPath(new URL('../../', import.meta.url));
const root = join(project, 'work', `live-${Date.now()}`);
mkdirSync(root, { recursive: true });
const dbPath = join(root, 'acceptance.sqlite');
let store = new Store(dbPath);
const mcp = createMcpServer(store);
await new Promise(resolve => mcp.listen(0, '127.0.0.1', resolve));
let runner = new Runner(store, { codexBin: resolveCodexBin(process.env.CODEX_BIN || 'codex'), workspaceRoot: root, codexHome: process.env.CODEX_HOME || join(homedir(), '.codex'), mcpUrl: `http://127.0.0.1:${mcp.address().port}`, autoResume: false, retryableExitCodes: [], maxRetries: 0, maxRunMs: 180000 });
const evidence = { model, root, steps: [], status: 'running' };
const step = async (name, action) => { try { await action(); evidence.steps.push({ name, status: 'passed' }); console.log(`PASS ${name}`); } catch (error) { evidence.steps.push({ name, status: 'failed', error: String(error) }); throw error; } };
const executeNext = async () => {
  const previous = store.list('runs').length;
  assert.equal(await runner.runOne(), true);
  const run = store.rows('SELECT * FROM runs ORDER BY rowid DESC LIMIT 1')[0];
  assert.equal(store.list('runs').length, previous + 1);
  assert.equal(run.status, 'completed', `${run.reason}`);
};
try {
  const make = (name, role) => store.employeeCreate('operator', name, { name, role, responsibility: '격리된 연동 검증. 셸·파일 수정·외부 통신을 하지 마세요. 제공된 ai_employee MCP와 텍스트 응답만 사용하세요.', model, persona: '', skillIds: [], cwd: root });
  const manager = make('검증 관리자', 'manager'), worker = make('검증 실무자', 'worker');
  await step('관리자·실무자 실제 세션 초기화', async () => { await executeNext(); await executeNext(); });
  const managerCodexId = store.get('sessions', manager.sessionId).codex_id;
  const workerCodexId = store.get('sessions', worker.sessionId).codex_id;
  store.setCallPermissions(manager.employeeId, [worker.employeeId]);
  const prepare = store.wake(manager.employeeId, Date.now(), 'live-session-create');
  store.run('UPDATE jobs SET prompt=? WHERE id=?', `실무자 ${worker.employeeId}에게 session_create를 idempotency_key=live-new-worker-context, label=두번째 업무 맥락 으로 정확히 한 번 호출하세요. 반환된 operationId로 operation_get을 조회하고 즉시 응답을 끝내세요. 위임·업무 생성·대기·셸 실행은 하지 마세요.`, prepare.jobId);
  await step('관리자 MCP 새 실무 세션 생성·비동기 상태 확인', async () => { await executeNext(); assert.ok(store.row("SELECT sequence FROM mcp_calls WHERE employee_id=? AND tool='session_create' AND status='success'", manager.employeeId)); });
  const replacement = store.row('SELECT * FROM sessions WHERE employee_id=? AND id<>?', worker.employeeId, worker.sessionId);
  assert.ok(replacement, '새 실무 세션이 접수되어야 한다');
  await step('새 실무 세션 초기화·기존 세션 보존', async () => { await executeNext(); assert.equal(store.get('sessions', String(replacement.id)).is_current, 1); assert.equal(store.get('sessions', worker.sessionId).is_current, 0); assert.equal(store.get('sessions', worker.sessionId).codex_id, workerCodexId); });

  const order = store.workOrderCreate('operator', 'goal', { managerId: manager.employeeId, title: '연동 검증', body: '실무 AI에게 고정 문자열 LIVE-VERIFIED를 반환하도록 단 하나의 작업을 위임하세요.', acceptance: '실무자 checkpoint·결과 제출·관리자 보고' });
  const wake = store.wake(manager.employeeId, Date.now(), 'live-test');
  store.run('UPDATE jobs SET prompt=? WHERE id=?', `whoami와 usage, allowed_workers, session_list(worker_id=${worker.employeeId})로 신원과 허용 대상·세션을 확인하세요. 작업지시 ${order.workOrderId}에 대하여 worker ${worker.employeeId}에게 session_id=${worker.sessionId}를 명시한 task_delegate를 정확히 한 번 호출하세요. 현재 세션이 아닌 이 과거 업무 세션을 의도적으로 이어가는 검증입니다. 작업 제목은 연동 검증, 목표는 'LIVE-VERIFIED 문자열을 응답하고 task_checkpoint로 완료 조건에 근거를 기록한 뒤 task_result_submit으로 제출하세요', criteria는 [{id:'live',label:'고정 문자열 반환',weight:1}] 입니다. 접수 후 operation_get으로 상태를 조회하고 즉시 응답을 끝내세요. 작업 완료를 기다리거나 셸을 실행하지 마세요.`, wake.jobId);
  await step('관리자의 실제 MCP 위임·비동기 접수', async () => { await executeNext(); assert.equal(store.list('tasks').length, 1); for (const tool of ['whoami','usage','allowed_workers','session_list','task_delegate','operation_get']) assert.ok(store.row("SELECT sequence FROM mcp_calls WHERE employee_id=? AND tool=? AND status='success'", manager.employeeId, tool), `MCP ${tool} 미확인`); });
  await step('실무자의 기존 세션 이어가기·근거 제출', async () => { await executeNext(); const task = store.list('tasks')[0]; assert.equal(task.status, 'reviewing'); assert.match(String(task.result), /LIVE-VERIFIED/); for (const tool of ['task_checkpoint','task_result_submit']) assert.ok(store.row("SELECT sequence FROM mcp_calls WHERE employee_id=? AND tool=? AND status='success'", worker.employeeId, tool), `실무 MCP ${tool} 미확인`); assert.ok(JSON.parse(task.criteria_json).every(c => c.verified && c.evidence)); assert.equal(store.get('sessions', worker.sessionId).codex_id, workerCodexId); });
  const report = store.wake(manager.employeeId, Date.now() + 1, 'live-report');
  store.run('UPDATE jobs SET prompt=? WHERE id=?', `inbox_list와 work_order_get(${order.workOrderId})로 근거를 확인하고 work_order_report_submit으로 최종 보고서를 제출하세요. expected_revision은 조회한 revision을 사용하고 evidence에는 task의 완료 근거를 명시하세요. 새 작업을 위임하지 마세요.`, report.jobId);
  await step('관리자 기존 세션·최종 보고', async () => { await executeNext(); assert.equal(store.get('work_orders', order.workOrderId).status, 'reported'); assert.ok(store.list('tasks').every(task => task.status === 'completed')); assert.equal(store.get('sessions', manager.sessionId).codex_id, managerCodexId); });
  const interview = store.interviewCreate(manager.employeeId, '연동 테스트 방향 조정');
  await step('독립 면담 초기화', executeNext);
  const interviewCodexId = store.get('sessions', String(interview.session_id)).codex_id;
  store.interviewMessage(String(interview.id), 'operator', '후속 답변에는 방향 토큰 DIRECTION-VERIFIED를 포함해 주세요. 외부 작업은 하지 마세요.');
  await step('같은 면담 세션 이어가기', async () => { await executeNext(); assert.equal(store.get('sessions', String(interview.session_id)).codex_id, interviewCodexId); });
  store.interviewApply('operator', 'direction', String(interview.id), 'DIRECTION-VERIFIED를 포함한 간결한 확인 응답만 하세요. 새 작업·외부 부작용은 수행하지 마세요.');
  await step('업무 세션 방향 적용', async () => { await executeNext(); assert.ok(store.eventsForSession(manager.sessionId).some(e => e.kind === 'assistant' && String(e.content).includes('DIRECTION-VERIFIED'))); assert.equal(store.get('sessions', manager.sessionId).codex_id, managerCodexId); });
  await runner.shutdown();
  await new Promise(resolve => mcp.close(resolve));
  store.close(); store = new Store(dbPath);
  await step('DB 재시작 후 세션·이력 보존', async () => { assert.equal(store.get('sessions', manager.sessionId).codex_id, managerCodexId); assert.ok(store.eventsForSession(worker.sessionId).some(e => e.kind === 'assistant')); assert.equal(store.get('work_orders', order.workOrderId).status, 'reported'); assert.ok(store.list('tasks').every(task => task.status === 'completed')); });
  evidence.status = 'passed';
  evidence.targets = { managerId: manager.employeeId, workerId: worker.employeeId, managerSessionId: manager.sessionId, workerSessionId: worker.sessionId, replacementWorkerSessionId: replacement.id, managerCodexId, workerCodexId, interviewId: interview.id, interviewCodexId, workOrderId: order.workOrderId };
  evidence.mcpCalls = store.rows('SELECT employee_id,tool,status FROM mcp_calls ORDER BY sequence');
} catch (error) {
  evidence.status = 'failed'; evidence.error = String(error); process.exitCode = 1; console.error(String(error));
} finally {
  await runner.shutdown();
  if (mcp.listening) await new Promise(resolve => mcp.close(resolve));
  store.close();
  writeFileSync(join(root, 'result.json'), JSON.stringify(evidence, null, 2), 'utf8');
  console.log(`RESULT ${join(root, 'result.json')}`);
}
