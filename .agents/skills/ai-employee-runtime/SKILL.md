---
name: ai-employee-runtime
description: nowonbun-ai-employee의 영속 Codex 세션·Runner·예약 wake·면담·비동기 Job을 변경하거나 진단할 때 재개·직렬화·취소·복구 계약을 검증합니다.
---

# AI 직원 실행·세션·예약

## 적용 범위와 상위 연결
Runner·Scheduler·세션 교체·면담 전달·재시도·종료에 선택한다. 실제 서브에이전트 위임을 시작하라는 뜻이 아니다.
공통 [ai-agent](C:/Users/nowonbun/.agents/skills/action-management_ai-agent/SKILL.md)의 State and Memory Rules·Observability and Verification Rules,
[automation](C:/Users/nowonbun/.agents/skills/action-management_automation/SKILL.md)의 Failure and Recovery Rules,
[typescript-engineering](C:/Users/nowonbun/.agents/skills/typescript-engineering/SKILL.md)의 비동기와 오류를 실행 전에 읽는다.
공통 제약은 원본이 소유하며 여기서는 세션 상태·큐·스케줄 선택을 구체화한다.

# Must

## 원본과 수명주기
- [runner.ts](../../../src/app/runner.ts), [scheduler.ts](../../../src/app/scheduler.ts), [domain.ts](../../../src/app/domain.ts), [Store](../../../src/app/store.ts)의 관련 함수를 함께 확인한다.
- [main.ts](../../../src/app/main.ts)는 활성 리스너 준비 후 Runner/Scheduler를 시작한다. 종료는 자식·리스너 정리 후 DB를 닫는다.
- 모델·동시 실행·시간 상한은 현재 main/runtime-config·명시적 환경을 확인한다. 과거 모델 목록을 현재 권한으로 가정하지 않는다.

## 세션
| 사건 | 계약과 확인 위치 |
|---|---|
| 직원 생성 | 세션·initialize Job 함께 접수, thread.started 후 codex_id 확정 |
| 일반 요청 | domain.buildCodexArgs가 저장 ID로 exec resume |
| 새 업무 맥락 | employeeSessionAdd pending_replacement, bindCodexSession에서 current 전환 |
| 과거 세션 위임 | 해당 직원의 준비된 업무 session_id 지정, 면담 세션 거부 |
| 같은 세션 작업 | claimJob에서 동일 session_id의 running 중복 금지 |
| 다른 세션 작업 | Runner maxConcurrent 상한 내 동시 실행 |

DB session ID·employee ID·실제 Codex ID를 구분한다.
초기화 프롬프트는 시스템이 세션을 이미 연결함을 설명하며 불필요한 session_create를 유도하지 않는다.

## 실행·이력·취소
- Job 접수·Run completed·Task reviewing/completed·WorkOrder reported를 따로 판정한다.
- task Run은 직원 활성·호출 권한·업무 중지를 실행 시 다시 검사한다. 레거시 하위 Task는 taskWorkOrder로 조상을 확인한다.
- stdout/stderr UTF-8 디코딩·JSONL을 유지하고 assistant·공개 tool·usage·error와 비공개 추론을 구분한다.
- 자동 재개는 autoResume·허용 종료 코드·횟수·실제 세션 ID·도구 실행 여부를 확인한다. domain.retryAt의 최소 대기와 Retry-After 처리를 보존한다.
- 실행 MCP 토큰은 Run 최대 시간+60초이며 finally에서 회수된다. 자식 환경 허용 목록에 운영자·관리자 비밀을 넣지 않는다.
- 시간 제한 종료와 실제 프로세스 종료를 구분한다. cancelRun/shutdown 후 토큰·Run·Job 저장까지 확인한다.

## wake·계속 업무
- 현재 Scheduler는 30초 간격이다. 관리자 wake는 최근 한 회차·최대 24시간 범위와 유일 키로 중복을 막으며 누락 시각을 무제한 재생하지 않는다.
- WorkProcess 회차는 tick당 상한 500과 process_id+scheduled_at 유일성을 유지한다. due/missed와 실제 실적을 구분한다.
- cron·timezone 검증은 Store/cron-parser를 확인하고 테스트에는 고정 시각을 전달한다.

## 1on1·방향
- interviewCreate는 별도 세션, interviewMessage는 같은 면담 세션을 이어간다.
- 면담은 read-only sandbox이며 업무 MCP·직원 토큰을 전달하지 않는다.
- interviewApply는 확정 direction만 현재 업무 세션에 전달한다. 면담 전체 공유나 목표·권한 자동 변경으로 확장하지 않는다.
- 업무·면담 이력을 각각 유지한다. 사용자 계약은 [EMPLOYEE_MCP.md](../../../src/EMPLOYEE_MCP.md)를 확인한다.

# Must NOT
- 재시작한 running Run을 성공으로 추정하거나 결과 불명 작업을 새 키로 자동 재접수하지 않는다.
- 기존 codex_id를 임의 교체하거나 새 세션으로 조용히 전환하지 않는다.
- 경로 검증·샌드박스·내부 MCP 승인 범위를 전역 무제한 실행으로 바꾸지 않는다.

# Definition of Done
- runner/scheduler/runtime-config/session-contract 검사로 변경한 수명주기·실패 경로가 확인된다.
- 재시작 상태 분기·세션 동일성·이력·자식 종료·토큰 회수가 유지된다.
- CLI 이벤트·인수·타이머·스냅샷 변경 시 안내와 테스트를 재검토한다.
