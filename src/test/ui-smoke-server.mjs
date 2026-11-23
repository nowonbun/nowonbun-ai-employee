// 수동 UI 검증용: 운영 데이터·실제 Codex를 사용하지 않는 메모리 전용 서버.
import { Store } from '../dist/store.js';
import { createServer } from '../dist/server.js';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const store = new Store(':memory:');
const employee = store.employeeCreate('operator', 'ui', { name: 'UI 검증 관리자', responsibility: '격리된 화면 검증', role: 'manager', model: 'gpt-6-luna', persona: '', skillIds: [], cwd: root });
store.bindCodexSession(employee.sessionId, randomUUID());
store.run("UPDATE jobs SET status='completed'");
const interview = store.interviewCreate(employee.employeeId, '방향 조정 검증');
store.appendEvent(String(interview.session_id), null, 'assistant', '방향 조정 내용을 확정한 후 업무에 적용해 주세요.');
const server = createServer(store, { operatorToken: 'isolated-ui-test-token-only', publicDir: fileURLToPath(new URL('../public', import.meta.url)), workspaceRoot: root });
server.listen(0, '127.0.0.1', () => console.log(`UI_SMOKE_URL=http://127.0.0.1:${server.address().port}`));
const shutdown = () => server.close(() => { store.close(); process.exit(0); });
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
