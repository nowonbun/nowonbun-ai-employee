---
name: ai-employee-maintenance
description: nowonbun-ai-employee의 장애·운영 점검·업데이트·복구를 다룰 때 최소 상태 증거로 원인을 분리하고 이력을 보존하는 유지보수 절차를 선택합니다.
---

# AI 직원 시스템 유지보수·복구

## 적용 범위와 상위 연결
운영 진단·복구 검토·업데이트에 선택한다. 기능 구현은 ai-employee-development, DDL 수정은 ai-employee-database가 담당한다.
공통 [coding-assistant](C:/Users/nowonbun/.agents/skills/action-management_coding-assistant/SKILL.md)의 Execution·Reporting,
[automation](C:/Users/nowonbun/.agents/skills/action-management_automation/SKILL.md)의 Failure and Recovery Rules·Security and Operability Rules를 실행 전에 읽는다.
공통 제약은 원본이 소유하며 여기서는 프로젝트 진단 위치·복구 선택을 구체화한다.

# Must

## 인수
- [실행 안내](../../../src/README.md), [작업 기록](../../../work/progress.ko.md), [검증 결과](../../../test-case/results.ko.md)로 이전 완료·미완료를 구분한다.
- 현재 git 상태·관련 버전·오류 코드와 Operation/Job/Run/세션 ID만 확인한다. 설정은 필요한 키의 존재·형식·비밀을 제거한 값으로 조사한다.
- 상태 진단은 읽기 전용에서 시작한다. npm start로 진단하면 기존 큐·일정도 움직일 수 있음을 먼저 판단한다.

## 증상별 탐색
| 증상 | 우선 근거 | 다음 판단 |
|---|---|---|
| 시작·포트 충돌 | main/runtime-config·시작 로그 | 포트·관리 활성·기존 실행 주체; 불명 프로세스 종료 금지 |
| 웹 정상·MCP 실패 | 포트 분리·토큰·경로·Host/Origin | 웹/직원/관리 경계 혼용 확인 |
| MCP 사용자 취소 | runner 공개 tool/error·mcp_calls | 내부 승인 설정·annotation; 전역 완화로 해결하지 않기 |
| model_not_found | Run 공개 오류·현재 계정 모델 목록 | MODEL_CHOICES·세션 설정과 지원 목록 구분 |
| 대기·장기 실행 | jobs/runs·session_id·due_at | 직렬화·동시 상한·cooldown·활성·권한 |
| 재시작 후 확인 필요 | recoverInterrupted·마지막 Run·도구 이력 | 결과 불명 부작용 조사 후 재접수 판단 |
| 보고와 Task 불일치 | 하위 Task·회차·수락/재개 감사 | 근거·최종 수락·후속 위임 재개 상태 |
| 한글 손상·이력 누락 | events·해당 공개 로그·JSONL | UTF-8·재색인 source_key, 콘솔과 파일 구분 |
| 정책 불일치 | Run 스냅샷·정책/세션 revision | 최신 카탈로그와 당시 확정 버전 구분 |

원본: [main.ts](../../../src/app/main.ts), [runtime-config.ts](../../../src/app/runtime-config.ts), [runner.ts](../../../src/app/runner.ts),
[Store](../../../src/app/store.ts), [governance.ts](../../../src/app/governance.ts).

## 운영자 제어
- 관리 MCP는 whoami·usage로 현재 도구·입력을 확인한다. 대상 현재 revision/status와 idempotencyKey·필요한 confirm을 준비한다.
- run_cancel 응답은 취소 요청이다. 이후 Job/Run 상태로 실제 종료를 확인한다.
- job_control 허용 상태·현재 세션·최근 Run·도구 이력은 [maintenance.ts](../../../src/app/maintenance.ts)가 기준이다. 거부를 SQL로 우회하지 않는다.
- pending/unknown은 admin_operation_get과 관련 실제 자원에서 부작용을 확인한다. 새 키 생성으로 결과 불명을 덮지 않는다.
- 직원 복원이 호출 권한·일정·취소 작업을 자동 복원하지 않음을 확인한다. 복구 항목을 각각 판단한다.
- 세부 입력은 [관리 MCP 안내](../../../src/ADMIN_MCP.md)가 소유한다. 전체 함수 목록을 여기 다시 복사하지 않는다.

## 백업·업데이트
1. 대상 DB·workspace·Codex 홈·서비스 주체와 이번 범위를 확인한다.
2. 데이터 변경에는 일관 백업·테스트 복원·허용 중단·롤백 한계를 정한다. 열린 WAL 본체만 복사하지 않는다.
3. 승인된 복사본·임시 DB에서 스키마·무결성·이력을 검사한다. 백업 API·중지 명령은 현재 계약을 확인하고 선택한다.
4. 운영 정지는 Scheduler/Runner·자식·리스너·DB 종료 순서를 유지한다. 재시작은 기존 큐·일정 재활성화를 포함한다.
5. 대상 상태·이력·관련 검사 결과를 확인한다. DB 복원이 외부 AI의 파일·서비스 부작용까지 되돌린다고 가정하지 않는다.

## 인수인계
- 원인·근거 경로/ID·변경·실행/미실행 검사·다음 조치를 남긴다.
- 검증은 [TDD 안내](../ai-employee-development/references/testing.md)에서 선택한다. 점검에 실제 모델 시험을 일률적으로 요구하지 않는다.
- 과거 모델 결과·테스트 개수·포트를 현재 실행 증거로 취급하지 않는다.

# Must NOT
- DB·과거 로그·세션 ID를 지워 장애를 감추지 않는다.
- 같은 SQLite DB를 독립된 두 실행 인스턴스에서 복구·처리하게 하지 않는다.
- 환경변수·인증 파일·대화 원문 전체를 증거로 복제하지 않는다.
- 이 스킬 작성을 운영 설정 변경·토큰 발급·배포 승인으로 취급하지 않는다.

# Definition of Done
- 실패 계층과 증거가 연결되며 운영 변경·미변경 범위가 구분된다.
- 복구했다면 재실행·중복 부작용·이력 보존을 확인했다.
- 실행·인증·백업·관리 계약 변경 시 진단 절차를 재검토한다.
