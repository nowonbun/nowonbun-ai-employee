---
name: ai-employee-mcp
description: nowonbun-ai-employee의 직원용 stdio·내부 HTTP와 외부 관리 Streamable HTTP MCP를 개발하거나 진단할 때 계약·인증·멱등성·포트 격리를 유지합니다.
---

# AI 직원 시스템 MCP 구조·변경

## 적용 범위와 상위 연결
도구 추가, 입출력, 인증·승인, 라우트·관측 변경에 선택한다. 일반 DB 조사 전체에는 DB 스킬을 선택한다.
공통 [ai-agent](C:/Users/nowonbun/.agents/skills/action-management_ai-agent/SKILL.md)의 LLM and Tool Contract Rules·Decision Boundary Rules,
[typescript-engineering](C:/Users/nowonbun/.agents/skills/typescript-engineering/SKILL.md)의 타입과 경계를 실행 전에 읽는다.
공통 제약은 원본이 소유하며 여기서는 두 전송 경로·검증 위치를 구체화한다.

# Must

## 경계
| 영역 | 전송·코드 기본값 | 인증·원본 |
|---|---|---|
| 운영 웹/API | HTTP 127.0.0.1:3000 | OPERATOR_TOKEN, server.ts |
| 직원 실행 | Codex → stdio → HTTP 127.0.0.1:3001/internal/mcp | Run별 토큰, internal-tools.ts/mcp.ts/server.ts |
| 외부 운영 | Streamable HTTP 127.0.0.1:3002/mcp | ADMIN_MCP_TOKEN, admin-server.ts/admin-service.ts |

실제 포트는 [runtime-config.ts](../../../src/app/runtime-config.ts)와 승인된 실행 설정을 확인한다. 관리 토큰이 비면 관리 리스너는 비활성이다.

## 직원 도구 변경
1. [internal-tools.ts](../../../src/app/internal-tools.ts)의 설명·Zod 입력·usage와 도구명을 맞춘다. 현재 [mcp.ts](../../../src/app/mcp.ts) 등록과 내부 HTTP 입력 검증이 공유하는 원본이다.
2. [server.ts](../../../src/app/server.ts)의 mcpCall과 [Store](../../../src/app/store.ts)에서 직원·대상·소유권·활성·권한을 검증한다.
3. 읽기/쓰기·멱등성·closed-world annotation을 실제 동작에 맞춘다. 새 외부 부작용을 기존 주석에 숨기지 않는다.
4. SDK Client·HTTP 요청으로 등록·호출·거부를 확인한다.

whoami·usage·세션·Operation의 사용자 계약은 [EMPLOYEE_MCP.md](../../../src/EMPLOYEE_MCP.md)다.
task_delegate는 work_order_id 또는 parent_task_id 중 하나이며 session_id는 선택적 기존 업무 세션이다.

## 관리 도구 변경
- [AdminService](../../../src/app/admin-service.ts)의 카탈로그·strict schema·flags·조회 필드가 기준이고 usage는 그 카탈로그에서 생성된다.
- 쓰기의 idempotencyKey, 파괴적 변경 confirm, 해당 자원의 expectedRevision/version을 기존 방식으로 연결한다.
- 비동기 flag는 외부 효과의 결과 불명을 구분한다. 긴 모델 추론을 HTTP 연결에서 기다리라는 뜻이 아니다.
- 바깥 관리 Operation completed는 관리 처리 완료다. 반환된 안쪽 operationId·jobId·Run을 따로 확인한다.
- records_list의 nextCursor와 민감 테이블 비노출을 유지한다. [ADMIN_MCP.md](../../../src/ADMIN_MCP.md)를 함께 갱신한다.

## 승인·격리·관측
- [Runner](../../../src/app/runner.ts)의 ai_employee 전용 승인 범위를 다른 MCP·전역 실행까지 확대하지 않는다. 면담에는 업무 MCP를 전달하지 않는다.
- [admin-server.ts](../../../src/app/admin-server.ts)의 Host/Origin·토큰 구분·메서드·body 상한 변경은 거부 경로도 검사한다.
- [governance.ts](../../../src/app/governance.ts)의 callId·직원·도구·대상·결과 관측은 실제 권한 검사나 업무 완료 판정과 별개다.

# Must NOT
- 직원 MCP에서 관리 CRUD나 외부 관리 토큰 권한을 우회 제공하지 않는다.
- 입력·인증 오류와 승인 취소를 빈 성공 결과로 변환하지 않는다.
- stdio stdout에 진단 로그를 섞지 않는다. 프로토콜과 stderr·공개 events를 구분한다.
- usage를 고정 목록으로 복사해 실제 등록·스키마와 어긋나게 하지 않는다.

# Definition of Done
- mcp/session-contract 및 관련 admin-server/admin-service/port-separation 테스트로 계약을 확인한다.
- 입력·권한 거부, 멱등 재전송, schema/usage·annotation과 토큰·포트 분리가 유지된다.
- SDK·전송·도구명·승인 정책 변경 시 안내와 테스트를 재검토한다.
