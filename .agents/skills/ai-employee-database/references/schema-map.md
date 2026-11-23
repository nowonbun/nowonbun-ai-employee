# SQLite 관계 지도

원본은 [db.ts](../../../../src/app/db.ts), [store.ts](../../../../src/app/store.ts), [maintenance.ts](../../../../src/app/maintenance.ts)다.
이 문서는 DDL 복제본이 아니다. 실제 컬럼·FK·CHECK·인덱스는 현재 코드를 확인한다.

## 관계와 테이블
| 그룹 | 테이블 | 확인할 연결 |
|---|---|---|
| 직원·조직·권한 | employees, organizations, call_permissions | 활성·직속·순환·권한 회수 |
| 세션 | sessions | employee_id, codex_id UNIQUE, is_current partial unique, 면담 |
| 접수·실행 | operations, jobs, runs | operation_id/job_id/session_id, actor/action/idem_key와 hash |
| 목표·작업 | work_orders, tasks, work_logs | manager/worker, parent_task_id, criteria_json, revision·근거 |
| 계속 업무 | work_processes, work_cycles | process_id+scheduled_at UNIQUE, due/missed/실적 |
| 깨우기 | schedules, wake_events | cron/timezone, manager+시각+reason UNIQUE |
| 면담 | interviews, interview_messages | 별도 session_id, open/closed, 발언 actor |
| 이력·알림 | events, inbox, log_imports | session/run, 공개 종류·출처, consumed_at, source_key |
| 스킬·페르소나 | skills, skill_versions, personas, persona_versions | 현재 값·과거 버전, 정규 본문·hash |
| 정책·확정 실행 | ai_policy_versions, run_skill_snapshots | 공통/개별 revision, 확정 skills_json |
| 관측·감사 | mcp_calls, observability_meta, audit_events | 호출 ID, 직원·도구·결과, actor·대상·행위 |
| 관리 접수 | admin_operations | tool+idem_key UNIQUE, pending/completed/unknown |
| 보관·보조 revision | resource_archives, maintenance_revisions | resource+target 복합키, archive/복원 |
| 설정·요금 | settings, model_prices | key/model 기본키, revision/version, null과 0 구분 |
| 실행 인증 | mcp_tokens | token_hash, employee_id, expires_at |

개념 경로는 employees → sessions → jobs → runs → events/스냅샷,
work_orders → tasks → work_logs, tasks.parent_task_id → 상위 Task다.
이는 전부 DB FK라는 뜻이 아니다. employees.org_id/supervisor_id, jobs.ref_id, inbox.ref_id 등은 DDL과 Store 검증을 함께 확인한다.

## 필드와 키
- events.id·mcp_calls.sequence는 정수다. 일반 업무 UUID 외에 schedules.manager_id, model_prices.model, settings.key와 복합키가 있다. 모든 테이블을 id로 조회하지 않는다.
- Row는 Record<string,string|number|null>이다. criteria_json·skill_ids·skills_json·result_json 등 JSON 문자열은 실제 내용을 검증한다.
- is_current·enabled는 SQLite 정수다. API boolean을 단순 타입 단언으로 변환하지 않는다.

## 트랜잭션·호환성
- Store.tx는 외부 transaction과 중첩 savepoint를 구분한다.
- Store.mutate는 actor/action/키·payload hash로 중복을 판정한다. 결과 JSON과 실행 상태는 별개다.
- AdminService.execute는 동기 관리 변경·멱등 기록·감사를 묶고 비동기 외부 효과 실패는 unknown으로 남긴다.
- openDatabase의 FK ON·WAL·busy_timeout을 확인한다. 동기 DB 트랜잭션에 긴 외부 I/O를 넣지 않는다.
- DB 백업은 SQLite 일관 백업 도구 또는 확인된 중지·체크포인트 절차를 사용하고 임시 복원으로 확인한다. 기존 운영 DB에 스키마 테스트를 실행하지 않는다.

## 비파괴 점검 예시
복사본 또는 승인된 대상의 절대 DB_PATH를 명시한 뒤 실행한다. 이 예시는 .env를 자동 로드하지 않는다.

```powershell
@'
import { DatabaseSync } from 'node:sqlite';
if (!process.env.DB_PATH) throw new Error('검사할 DB_PATH가 필요합니다.');
const db = new DatabaseSync(process.env.DB_PATH, { readOnly: true });
try {
  console.log(db.prepare('PRAGMA quick_check').all());
  console.log(db.prepare('PRAGMA foreign_key_check').all());
  console.log(db.prepare('SELECT status,count(*) AS n FROM jobs GROUP BY status').all());
  console.log(db.prepare('SELECT status,count(*) AS n FROM runs GROUP BY status').all());
} finally { db.close(); }
'@ | node --input-type=module
```

이 검사만으로 업무 근거의 정확성이나 외부 부작용 부재가 증명되지는 않는다.
