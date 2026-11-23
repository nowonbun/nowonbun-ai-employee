---
name: ai-employee-database
description: nowonbun-ai-employee의 SQLite 스키마·쿼리·업무 상태·멱등성·이력을 변경하거나 조사할 때 관계·트랜잭션·기존 DB 호환성을 검증합니다.
---

# AI 직원 시스템 DB 구조·변경

## 적용 범위와 상위 연결
db.ts·Store·관리 영속성 조사/변경에 선택한다. CSS·도구 설명만 바꾸는 경우에는 선택하지 않는다.
공통 [typescript-engineering](C:/Users/nowonbun/.agents/skills/typescript-engineering/SKILL.md)의 타입과 경계,
[coding-assistant](C:/Users/nowonbun/.agents/skills/action-management_coding-assistant/SKILL.md)의 Planning and Impact,
[source-code-tdd-rule](C:/Users/nowonbun/.agents/skills/runtime-management_source-code-tdd-rule/SKILL.md)의 Test Selection을 실행 전에 읽는다.
공통 제약은 원본이 소유하며 여기서는 SQLite 관계·변환 대상·불변식을 구체화한다.

# Must

## 원본
- 구조·제약은 [db.ts](../../../src/app/db.ts), 업무는 [store.ts](../../../src/app/store.ts), 관리 보관·복원은 [maintenance.ts](../../../src/app/maintenance.ts)가 기준이다.
- [관계 지도](references/schema-map.md)로 탐색하되 컬럼·순서·제약은 현재 DDL을 다시 읽는다.
- 변경 영향에는 위치 기반 INSERT, 조회 허용 테이블, API·웹 읽기 모델을 포함한다.

## 프로젝트 불변식
- DB session ID·employee ID·실제 codex_id를 구분한다. 직원별 is_current=1은 partial unique index로 하나지만 이전 세션·면담은 보존된다.
- Task 계층은 taskWorkOrder와 workOrderReportSubmit의 재귀 조회를 확인한다. 레거시 하위 Task의 work_order_id=NULL을 관계 없음으로 단정하지 않는다.
- 최종 보고는 하위 Task 근거와 미완료 회차까지 판정하며 수락 Task의 상태·revision·감사를 같은 트랜잭션에서 갱신한다.
- 보고 후 새 위임은 reported → active, revision 증가·이전 보고 보존을 검증한다. 새 대기 Task와 보고 완료 표시가 공존하지 않게 한다.
- 조직·직속 관계와 call_permissions는 별개다. JOIN 편의로 호출 권한 검사를 대신하지 않는다.
- 내부 Store.mutate와 외부 admin_operations의 키 범위를 각각 유지하고 같은 키 다른 입력의 충돌·동일 입력 재전송을 검사한다.
- revision, 카탈로그 version, 정책 revision을 한 카운터로 취급하지 않는다.

## 스키마 변경
1. 임시 새 DB와 이전 구조 fixture의 업그레이드를 나눠 재현한다.
2. 컬럼·인덱스·변환·되돌릴 수 없는 영향을 정한다. 범용 migration framework가 있다고 가정하지 않는다.
3. CREATE TABLE IF NOT EXISTS 수정만으로 기존 테이블이 바뀐다고 가정하지 않는다. PRAGMA table_info 기반 호환 코드와 명시적 변환을 검토한다.
4. Store.tx의 중첩 savepoint, 감사·멱등 기록의 롤백, FK·유일성을 검사한다.
5. Store/관리/API 회귀를 실행한다. 운영 적용에는 별도 일관 백업·복원 검증과 현재 승인 범위를 확인한다.

# Must NOT
- 컬럼 추가 후 INSERT INTO ... VALUES의 개수·순서를 확인하지 않은 채 배포하지 않는다.
- 운영 DB를 fixture로 쓰거나 삭제하여 스키마 결함을 감추지 않는다.
- WAL 모드의 열린 DB 본체만 복사한 것을 일관 백업으로 보고하지 않는다.
- Store.list의 최대 500건을 전체 데이터 수로 취급하지 않는다. 전체 운영 조회는 records_list 커서를 쓴다.
- 보관·정책 해제를 실행·대화·감사 이력의 물리 삭제로 바꾸지 않는다.

# Definition of Done
- 새 DB·기존 DB의 구조·값·관계가 검증된다.
- 영향 범위의 멱등성·동시 수정 충돌·실패 롤백·과거 이력 보존이 확인된다.
- DDL·테이블 허용 목록·읽기 모델 변경 시 관계 지도를 재검토한다.
