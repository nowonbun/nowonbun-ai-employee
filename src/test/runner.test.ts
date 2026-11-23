import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../app/store.ts';
import { Runner } from '../app/runner.ts';

test('JSONL 청크가 한국어 UTF-8 문자 중간에서 나뉘어도 대화 원문을 보존한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-utf8-'));
  const fake = join(root, 'fake.cjs');
  writeFileSync(fake, `process.stdin.resume();process.stdin.on('end',()=>{console.log(JSON.stringify({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'}));const b=Buffer.from(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'한글 원문 보존'}})+'\\n');const i=b.indexOf(Buffer.from('한'))+1;process.stdout.write(b.subarray(0,i));setTimeout(()=>process.stdout.write(b.subarray(i)),100);});`, 'utf8');
  const store = new Store(join(root, 'test.sqlite'));
  try {
    const employee = store.employeeCreate('operator', 'one', { name: '인코딩', responsibility: '검증', role: 'worker', model: 'gpt-5.6-sol', persona: '', skillIds: [], cwd: root });
    const runner = new Runner(store, { codexBin: process.execPath, codexArgsPrefix: [fake], workspaceRoot: root, codexHome: root, mcpUrl: 'http://127.0.0.1', autoResume: false, retryableExitCodes: [], maxRetries: 0 });
    await runner.runOne();
    assert.equal(store.eventsForSession(employee.sessionId).find(e => e.kind === 'assistant')?.content, '한글 원문 보존');
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('CLI 실패 이벤트와 긴 stderr의 최초 원인은 토큰 없이 보존한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-errors-'));
  const fake = join(root, 'fake.cjs');
  writeFileSync(fake, `process.stdin.resume();process.stdin.on('end',()=>{console.log(JSON.stringify({type:'error',message:'MODEL_INIT_FAILED Bearer secret-diagnostic-token'}));process.stderr.write('ROOT_CAUSE '+ 'x'.repeat(10000));process.exitCode=1;});`, 'utf8');
  const store = new Store(join(root, 'test.sqlite'));
  try {
    const employee = store.employeeCreate('operator', 'one', { name: '오류 검증', responsibility: '검증', role: 'worker', model: 'gpt-6-luna', persona: '', skillIds: [], cwd: root });
    const runner = new Runner(store, { codexBin: process.execPath, codexArgsPrefix: [fake], workspaceRoot: root, codexHome: root, mcpUrl: 'http://127.0.0.1', autoResume: false, retryableExitCodes: [], maxRetries: 0 });
    await runner.runOne();
    const errors = store.eventsForSession(employee.sessionId).filter(event => event.kind === 'error');
    assert.ok(errors.some(event => String(event.content).includes('MODEL_INIT_FAILED')));
    assert.ok(!JSON.stringify(errors).includes('secret-diagnostic-token'));
    assert.match(String(store.list('runs')[0]?.reason), /MODEL_INIT_FAILED/);
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('비대화형 실행은 내부 MCP만 사전 승인하고 workspace 샌드박스를 유지한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-approval-'));
  const fake = join(root, 'fake.cjs');
  writeFileSync(fake, `process.stdin.resume();process.stdin.on('end',()=>{console.log(JSON.stringify({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(process.argv.slice(2))}}));});`, 'utf8');
  const store = new Store(join(root, 'test.sqlite'));
  let tokenTtl = 0;
  const issue = store.tokenIssue.bind(store);
  store.tokenIssue = (employeeId, ttlMs) => { tokenTtl = ttlMs ?? 3600000; return issue(employeeId, ttlMs); };
  try {
    const employee = store.employeeCreate('operator', 'one', { name: '승인 범위 검증', responsibility: '검증', role: 'worker', model: 'gpt-5.6-sol', persona: '', skillIds: [], cwd: root });
    const runner = new Runner(store, { codexBin: process.execPath, codexArgsPrefix: [fake], workspaceRoot: root, codexHome: root, mcpUrl: 'http://127.0.0.1', autoResume: false, retryableExitCodes: [], maxRetries: 0 });
    await runner.runOne();
    const args = JSON.parse(String(store.eventsForSession(employee.sessionId).find(e => e.kind === 'assistant')!.content)) as string[];
    assert.ok(args.includes('mcp_servers.ai_employee.default_tools_approval_mode="approve"'));
    assert.ok(args.includes('sandbox_mode="workspace-write"'));
    assert.ok(!args.some(arg => arg.includes('dangerously-bypass') || arg.includes('approval_policy=')));
    assert.ok(tokenTtl >= 4 * 3600000, 'MCP 토큰은 허용된 전체 추론 시간 동안 유효해야 한다');
    assert.equal(store.rows('SELECT * FROM mcp_tokens').length, 0);
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('중첩 turn.failed와 구조화 오류 없는 긴 stderr도 최초 원인을 보존한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-fallback-'));
  const store = new Store(join(root, 'test.sqlite'));
  try {
    for (const [index, code, expected] of [
      [0, `console.log(JSON.stringify({type:'turn.failed',error:{message:'NESTED_FAILURE'}}));`, 'NESTED_FAILURE'],
      [1, `process.stderr.write('ROOT_CAUSE '+ 'x'.repeat(10000));`, 'ROOT_CAUSE'],
    ] as const) {
      const fake = join(root, `fake-${index}.cjs`);
      writeFileSync(fake, `process.stdin.resume();process.stdin.on('end',()=>{${code}process.exitCode=1;});`, 'utf8');
      store.employeeCreate('operator', `employee-${index}`, { name: '오류', responsibility: '검증', role: 'worker', model: 'gpt-5.6-sol', persona: '', skillIds: [], cwd: root });
      const runner = new Runner(store, { codexBin: process.execPath, codexArgsPrefix: [fake], workspaceRoot: root, codexHome: root, mcpUrl: 'http://127.0.0.1', autoResume: false, retryableExitCodes: [], maxRetries: 0 });
      await runner.runOne();
      assert.match(String(store.rows('SELECT reason FROM runs ORDER BY rowid DESC LIMIT 1')[0]?.reason), new RegExp(expected));
    }
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});

test('가짜 CLI를 비동기로 실행해 실제 Session ID와 대화 이벤트를 DB에 남긴다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-runner-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const fake = join(root, 'fake-codex');
  writeFileSync(
    fake,
    '#!/usr/bin/env node\nprocess.stdin.resume(); process.stdin.on("end",()=>{ setTimeout(()=>{ console.log(JSON.stringify({type:"thread.started",thread_id:"11111111-1111-4111-8111-111111111111"})); console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:"준비 완료"}})); process.exit(0); },100); });\n',
    { mode: 0o755 }
  );
  const store = new Store(join(root, 'app.sqlite'));
  try {
    const created = store.employeeCreate('operator', 'one', {
      name: '실무',
      responsibility: '조사',
      role: 'worker',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const runner = new Runner(store, {
      codexBin: process.execPath,
      codexArgsPrefix: [fake],
      workspaceRoot: workspace,
      codexHome: root,
      mcpUrl: 'http://127.0.0.1:9999',
      autoResume: false,
      retryableExitCodes: [],
      maxRetries: 2,
    });
    const pending = runner.runOne();
    assert.ok(pending instanceof Promise);
    assert.equal(await pending, true);
    assert.equal(
      store.get('sessions', created.sessionId)?.codex_id,
      '11111111-1111-4111-8111-111111111111'
    );
    assert.equal(
      store
        .eventsForSession(created.sessionId)
        .some((event) => event.content === '준비 완료'),
      true
    );
    assert.equal(store.list('runs')[0]?.status, 'completed');
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('1on1은 독립 Session에서 응답하고 업무용 MCP를 전달하지 않는다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-interview-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const fake = join(root, 'fake-codex');
  writeFileSync(
    fake,
    `#!/usr/bin/env node\nlet input='';process.stdin.on('data',c=>input+=c);process.stdin.on('end',()=>{let id=input.includes('1on1')?'22222222-2222-4222-8222-222222222222':'11111111-1111-4111-8111-111111111111';console.log(JSON.stringify({type:'thread.started',thread_id:id}));console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:process.env.AI_EMPLOYEE_MCP_TOKEN?'MCP 있음':'면담 응답'}}));});\n`,
    { mode: 0o755 }
  );
  const store = new Store(join(root, 'app.sqlite'));
  try {
    const employee = store.employeeCreate('operator', 'one', {
      name: 'AI',
      responsibility: '조사',
      role: 'worker',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const runner = new Runner(store, {
      codexBin: process.execPath,
      codexArgsPrefix: [fake],
      workspaceRoot: workspace,
      codexHome: root,
      mcpUrl: 'http://127.0.0.1:9999',
      autoResume: false,
      retryableExitCodes: [],
      maxRetries: 2,
    });
    assert.equal(await runner.runOne(), true);
    const interview = store.interviewCreate(employee.employeeId, '1on1 상담');
    assert.equal(await runner.runOne(), true);
    store.interviewMessage(String(interview.id), 'operator', '1on1 이어서');
    assert.equal(await runner.runOne(), true);
    assert.equal(
      store.get('sessions', String(interview.session_id))?.codex_id,
      '22222222-2222-4222-8222-222222222222'
    );
    assert.equal(
      store
        .eventsForSession(String(interview.session_id))
        .filter((event) => event.content === '면담 응답').length,
      2
    );
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('관리 AI가 장시간 실행 중이어도 다른 Session의 작업 AI를 실행한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-concurrent-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const fake = join(root, 'fake-codex');
  writeFileSync(
    fake,
    `#!/usr/bin/env node\nlet input='';process.stdin.on('data',c=>input+=c);process.stdin.on('end',()=>{let manager=input.includes('관리 AI');let id=manager?'11111111-1111-4111-8111-111111111111':'22222222-2222-4222-8222-222222222222';setTimeout(()=>{console.log(JSON.stringify({type:'thread.started',thread_id:id}));},input.includes('장시간')?12000:50);});\n`,
    { mode: 0o755 }
  );
  const store = new Store(join(root, 'app.sqlite'));
  const runner = new Runner(store, {
    codexBin: process.execPath,
    codexArgsPrefix: [fake],
    workspaceRoot: workspace,
    codexHome: root,
    mcpUrl: 'http://127.0.0.1:9999',
    autoResume: false,
    retryableExitCodes: [],
    maxRetries: 2,
  });
  try {
    const manager = store.employeeCreate('operator', 'm', {
      name: '관리',
      responsibility: '총괄',
      role: 'manager',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const worker = store.employeeCreate('operator', 'w', {
      name: '실무',
      responsibility: '조사',
      role: 'worker',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    await runner.runOne();
    await runner.runOne();
    const wake = store.wake(manager.employeeId, Date.now(), 'manual');
    assert.ok(wake.jobId);
    store.run(
      'UPDATE jobs SET prompt=? WHERE id=?',
      '장시간 관리 AI 작업',
      wake.jobId
    );
    store.setCallPermissions(manager.employeeId, [worker.employeeId]);
    const order = store.workOrderCreate('operator', 'order', {
      title: '짧은 작업',
      body: '확인',
      acceptance: '결과',
      managerId: manager.employeeId,
    });
    const workerJob = store.taskDelegate(manager.employeeId, 'delegate', {
      workOrderId: order.workOrderId,
      workerId: worker.employeeId,
      title: '짧은 작업',
      goal: '확인',
      criteria: [{ id: 'a', label: '근거', weight: 1 }],
    }).jobId;
    runner.start();
    for (let attempt = 0; attempt < 100; attempt++) {
      if (store.get('jobs', workerJob)?.status === 'completed') break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(store.get('jobs', workerJob)?.status, 'completed');
    assert.equal(store.get('jobs', wake.jobId)?.status, 'running');
  } finally {
    await runner.shutdown();
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('운영자의 중지 요청은 실행 중인 자식 프로세스를 종료하고 취소 상태를 남긴다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-cancel-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const fake = join(root, 'fake-codex');
  writeFileSync(
    fake,
    '#!/usr/bin/env node\nprocess.stdin.resume();process.stdin.on("end",()=>setTimeout(()=>{},5000));\n',
    { mode: 0o755 }
  );
  const store = new Store(join(root, 'app.sqlite'));
  try {
    store.employeeCreate('operator', 'one', {
      name: 'AI',
      responsibility: '조사',
      role: 'worker',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const runner = new Runner(store, {
      codexBin: process.execPath,
      codexArgsPrefix: [fake],
      workspaceRoot: workspace,
      codexHome: root,
      mcpUrl: 'http://127.0.0.1:9999',
      autoResume: false,
      retryableExitCodes: [],
      maxRetries: 2,
    });
    const pending = runner.runOne();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const runId = String(store.list('runs')[0]?.id);
    assert.equal(runner.cancelRun(runId), true);
    await pending;
    assert.equal(store.get('runs', runId)?.status, 'cancelled');
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('위임 후 호출 권한이 만료된 Task는 실행하지 않는다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-permission-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const fake = join(root, 'fake-codex');
  writeFileSync(
    fake,
    `#!/usr/bin/env node\nlet input='';process.stdin.on('data',c=>input+=c);process.stdin.on('end',()=>{console.log(JSON.stringify({type:'thread.started',thread_id:input.includes('관리 AI')?'11111111-1111-4111-8111-111111111111':'22222222-2222-4222-8222-222222222222'}));});\n`,
    { mode: 0o755 }
  );
  const store = new Store(join(root, 'app.sqlite'));
  try {
    const manager = store.employeeCreate('operator', 'm', {
      name: '관리',
      responsibility: '총괄',
      role: 'manager',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const worker = store.employeeCreate('operator', 'w', {
      name: '실무',
      responsibility: '조사',
      role: 'worker',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const runner = new Runner(store, {
      codexBin: process.execPath,
      codexArgsPrefix: [fake],
      workspaceRoot: workspace,
      codexHome: root,
      mcpUrl: 'http://127.0.0.1:9999',
      autoResume: false,
      retryableExitCodes: [],
      maxRetries: 2,
    });
    await runner.runOne();
    await runner.runOne();
    store.setCallPermissions(manager.employeeId, [worker.employeeId]);
    const order = store.workOrderCreate('operator', 'order', {
      title: '조사',
      body: '조사',
      acceptance: '결과',
      managerId: manager.employeeId,
    });
    const task = store.taskDelegate(manager.employeeId, 'delegate', {
      workOrderId: order.workOrderId,
      workerId: worker.employeeId,
      title: '조사',
      goal: '확인',
      criteria: [{ id: 'a', label: '근거', weight: 1 }],
    });
    store.setCallPermissions(manager.employeeId, []);
    await runner.runOne();
    assert.equal(store.get('jobs', task.jobId)?.status, 'needs_attention');
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('허용된 일시 종료는 60초 이후 같은 Session에서 새 Run으로 재개한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-cooldown-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const fake = join(root, 'fake-codex');
  writeFileSync(
    fake,
    `#!/usr/bin/env node\nprocess.stdin.resume();process.stdin.on('end',()=>{console.log(JSON.stringify({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'}));process.exit(process.argv.includes('resume')?0:75);});\n`,
    { mode: 0o755 }
  );
  const store = new Store(join(root, 'app.sqlite'));
  try {
    const employee = store.employeeCreate('operator', 'a', {
      name: 'AI',
      responsibility: '확인',
      role: 'worker',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const runner = new Runner(store, {
      codexBin: process.execPath,
      codexArgsPrefix: [fake],
      workspaceRoot: workspace,
      codexHome: root,
      mcpUrl: 'http://127.0.0.1:9999',
      autoResume: true,
      retryableExitCodes: [75],
      maxRetries: 2,
    });
    await runner.runOne();
    const job = store.list('jobs')[0]!;
    assert.equal(job.status, 'cooldown');
    assert.ok(Number(job.due_at) >= Date.now() + 59000);
    store.run('UPDATE jobs SET due_at=0 WHERE id=?', String(job.id));
    await runner.runOne();
    assert.equal(store.get('jobs', String(job.id))?.status, 'completed');
    assert.equal(
      store.get('sessions', employee.sessionId)?.codex_id,
      '11111111-1111-4111-8111-111111111111'
    );
    assert.equal(store.list('runs').length, 2);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('Retry-After가 180초이면 60초보다 오래 기다린다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ai-employee-retry-after-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const fake = join(root, 'fake-codex');
  writeFileSync(
    fake,
    `#!/usr/bin/env node\nprocess.stdin.resume();process.stdin.on('end',()=>{console.log(JSON.stringify({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'}));console.log(JSON.stringify({type:'error',retry_after_ms:180000}));process.exit(75);});\n`,
    { mode: 0o755 }
  );
  const store = new Store(join(root, 'app.sqlite'));
  try {
    store.employeeCreate('operator', 'a', {
      name: 'AI',
      responsibility: '확인',
      role: 'worker',
      model: 'gpt-6.1-sol',
      persona: '',
      skillIds: [],
      cwd: workspace,
    });
    const runner = new Runner(store, {
      codexBin: process.execPath,
      codexArgsPrefix: [fake],
      workspaceRoot: workspace,
      codexHome: root,
      mcpUrl: 'http://127.0.0.1:9999',
      autoResume: true,
      retryableExitCodes: [75],
      maxRetries: 2,
    });
    await runner.runOne();
    const job = store.list('jobs')[0]!;
    assert.equal(job.status, 'cooldown');
    assert.ok(Number(job.due_at) >= Date.now() + 179000);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
