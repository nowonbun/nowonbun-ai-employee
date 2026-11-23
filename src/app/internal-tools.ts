import { z } from 'zod';

const uuid = z.string().uuid();
const text = (max = 10000) => z.string().trim().min(1).max(max);
const idem = { idempotency_key: text(200) };
const task = { ...idem, task_id: uuid };
const revision = { expected_revision: z.number().int().positive() };
const spec = (description: string, shape: z.ZodRawShape) => ({ description, schema: z.object(shape).strict() });

// 실제 MCP 등록·HTTP 유효성 검사·usage가 공유하는 단일 도구 계약.
export const internalTools = {
  whoami: spec('인증된 직원의 신원·역할·현재 세션을 확인합니다. 토큰은 반환하지 않습니다.', {}),
  usage: spec('도구 스키마·세션 이어가기·비동기 완료 확인 방법을 설명합니다.', { tool: text(100).optional() }),
  session_list: spec('본인 또는 호출이 허용된 실무자의 업무 세션 목록을 조회합니다.', { worker_id: uuid.optional(), cursor: z.number().int().nonnegative().default(0), limit: z.number().int().min(1).max(100).default(50) }),
  session_create: spec('허용 실무자의 새 업무 세션 초기화를 비동기로 접수합니다. 기존 이력은 보존합니다.', { ...idem, worker_id: uuid, label: text(100).optional() }),
  operation_get: spec('본인이 접수한 비동기 Operation과 Job/Run 상태를 조회합니다.', { operation_id: uuid }),
  allowed_workers: spec('호출이 허용된 활성 실무자를 조회합니다.', {}),
  inbox_list: spec('본인의 미처리 알림을 조회합니다.', {}),
  inbox_ack: spec('처리한 알림을 확인 처리합니다.', { inbox_id: uuid }),
  work_order_get: spec('담당 업무 지시를 조회합니다.', { work_order_id: uuid }),
  task_get: spec('담당 작업의 현재 버전과 완료 조건을 조회합니다.', { task_id: uuid }),
  work_process_list: spec('담당 계속 업무를 조회합니다.', {}),
  work_process_create: spec('업무 지시에 연결된 계속 업무를 등록합니다.', { ...idem, work_order_id: uuid, title: text(200), cron: text(200), timezone: text(100), deadline_minutes: z.number().int().positive() }),
  work_cycle_record: spec('계속 업무 회차에 결과와 근거를 기록합니다.', { ...idem, process_id: uuid, scheduled_at: z.number().int(), outcome: z.enum(['done', 'skipped_with_reason']), evidence: text(), derived_task_ids: z.array(uuid).default([]) }),
  task_delegate: spec('허용 실무자에게 비동기 위임합니다. session_id 생략 시 현재 업무 세션, 지정 시 해당 기존 업무 세션을 이어갑니다.', { ...idem, work_order_id: uuid.optional(), parent_task_id: uuid.optional(), worker_id: uuid, session_id: uuid.optional(), title: text(200), goal: text(5000), criteria: z.array(z.object({ id: text(200), label: text(1000), weight: z.number().positive() }).strict()).min(1) }),
  task_checkpoint: spec('완료 조건에 검증 근거를 기록합니다.', { ...task, ...revision, criterion_id: text(200), evidence: text() }),
  work_log_append: spec('본인의 다음 재개를 위한 업무 일지를 기록합니다.', { ...task, summary: text(), completed: z.string().max(10000).default(''), evidence: z.string().max(10000).default(''), remaining: z.string().max(10000).default(''), next_step: z.string().max(10000).default('') }),
  task_result_submit: spec('실무자가 관리자에게 작업 결과를 제출합니다.', { ...task, ...revision, result: text(), evidence: text() }),
  work_order_report_submit: spec('관리자가 사용자에게 업무 보고서를 제출합니다.', { ...idem, ...revision, work_order_id: uuid, report: text(), evidence: text() }),
};

export function internalAnnotations(name: string) {
  const readOnlyHint = ['whoami', 'usage', 'session_list', 'operation_get', 'allowed_workers', 'inbox_list', 'work_order_get', 'task_get', 'work_process_list'].includes(name);
  return { readOnlyHint, destructiveHint: false, idempotentHint: true, openWorldHint: false };
}

export function internalUsage(tool?: string) {
  const entries = Object.entries(internalTools).filter(([name]) => !tool || name === tool);
  return {
    tools: entries.map(([name, value]) => ({ name, description: value.description, inputSchema: z.toJSONSchema(value.schema, { io: 'input' }), annotations: internalAnnotations(name) })),
    workflow: ['whoami', 'allowed_workers', 'session_list', 'session_create (새 맥락이 필요한 경우만)', 'task_delegate', 'operation_get'],
    completion: '접수는 완료가 아닙니다. operation_get(operation_id)의 jobs/runs와 status를 확인하세요. completed는 CLI 실행 종료이며 업무 수락은 task_get의 완료 조건과 보고서로 별도 확인합니다.',
    retry: '시간 초과에는 동일 도구·동일 입력·동일 idempotency_key를 재사용하세요. 결과 불명은 운영자 확인 전 재실행하지 마세요.',
    sessions: '일반 요청은 기존 세션을 계속 resume합니다. task_delegate.session_id로 과거 업무 세션을 선택할 수 있으며 면담 세션은 지정할 수 없습니다.',
  };
}
