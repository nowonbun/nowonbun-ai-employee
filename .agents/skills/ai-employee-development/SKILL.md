---
name: ai-employee-development
description: nowonbun-ai-employee의 기능 구현·결함 수정·리팩터링에서 코드 책임과 변경 지점을 찾고 프로젝트 TDD와 검증 명령을 적용합니다.
---

# AI 직원 시스템 개발·TDD

## 적용 범위와 결정 소유권
이 저장소 개발의 착수점이다. 처음 인수하거나 여러 모듈을 변경할 때 선택한다.
단순 운영 조회에는 ai-employee-maintenance만 선택하고 다른 저장소에는 적용하지 않는다.
프로젝트 루트는 이 파일에서 ../../..이다. 다른 체크아웃은 실제 경로를 다시 확인한다.
기술·코드 탐색·검사 대상을 구체화하는 문서이며 구성 문서의 폴더 운영 책임이나 실행 권한을 새로 만들지 않는다.

## 공통 원본과 프로젝트 선택
실행 전 적용 구성 문서와 아래 원본의 해당 절을 읽는다. 경로만 적었다고 자동 상속되는 것은 아니다.

| 공통 소유자·실제 경로 | 참조 절 | 프로젝트 결정 |
|---|---|---|
| [coding-assistant](C:/Users/nowonbun/.agents/skills/action-management_coding-assistant/SKILL.md) | Planning and Impact, Verification | 변경 파일·소비자·완료 기준 |
| [source-code-tdd-rule](C:/Users/nowonbun/.agents/skills/runtime-management_source-code-tdd-rule/SKILL.md) | Test Selection, RED and GREEN Evidence | node:test 대상과 회귀 범위 |
| [typescript-engineering](C:/Users/nowonbun/.agents/skills/typescript-engineering/SKILL.md) | 타입과 경계, 비동기와 오류 | Node ESM·Zod·SQLite 실행 경계 |

공통 제약은 원본이 소유한다. 원본 누락·이동 시 관계를 확인하고 상속을 추정한 변경은 실행하지 않는다.

# Must

## 확인 자료와 선택
- [package.json](../../../src/package.json), [서버 tsconfig](../../../src/tsconfig.json), [웹 tsconfig](../../../src/tsconfig.web.json)에서 현재 실행기·빌드를 확인한다.
- 구조 탐색에는 [코드 지도](references/architecture.md), 테스트에는 [TDD 안내](references/testing.md)를 읽는다. 모든 참조를 한꺼번에 로드하지 않는다.
- [인수 사양](../../../test-case/acceptance-spec.ko.md)과 현재 구현이 다르면 원본·관찰 결과를 구분한다. 설계·프로토타입을 현재 동작의 증거로 대신하지 않는다.

| 변경 | 추가 프로젝트 스킬 |
|---|---|
| 스키마·쿼리·revision·멱등성·이력 | [ai-employee-database](../ai-employee-database/SKILL.md) |
| 직원/관리 MCP·인증·입력 | [ai-employee-mcp](../ai-employee-mcp/SKILL.md) |
| 세션·Codex·Runner·wake·면담 | [ai-employee-runtime](../ai-employee-runtime/SKILL.md) |
| 장애·업데이트·복구·운영 설정 | [ai-employee-maintenance](../ai-employee-maintenance/SKILL.md) |

## 원본 변경
- 서버는 src/app, 웹은 src/web의 원본을 수정한다. src/dist와 src/public/app.js를 원본 대신 직접 패치하지 않는다.
- 현재 웹은 순수 TypeScript·DOM 구현이다. Vue·React로 가정하지 않는다. [web/app.ts](../../../src/web/app.ts)의 escapeHtml, api, pendingKeys와 폼·비동기 갱신을 함께 확인한다.
- API 응답 변경은 실제 호출 웹·관리 MCP·내부 브리지와 해당 테스트까지 영향 분석한다.
- 정책·스킬 변경은 [governance.ts](../../../src/app/governance.ts)의 다음 Run 적용과 과거 스냅샷 보존을 검증한다.

# Flow
1. git 상태와 현재 원본으로 기존 변경과 이번 변경을 구분한다.
2. 관찰할 결함·새 계약에 맞는 관련 테스트에서 재현한다.
3. 최소 원본 변경 후 같은 대상을 재실행한다.
4. 영향받는 타입·동작·웹/MCP 계약을 검증하고 실제 결과를 남긴다.

# Must NOT
- 과거 성공 로그의 테스트 개수를 현재 완료 조건으로 고정하지 않는다.
- 이 .agents/skills와 DB의 AI 직원용 skills 카탈로그를 혼동하지 않는다. 이 폴더를 작성해도 실행 중 AI에게 자동 배포되지는 않는다.
- 개발 스킬 선택을 실제 모델 호출·서비스 시작 승인으로 취급하지 않는다. npm start는 Runner와 Scheduler를 시작한다.

# Definition of Done
- 수정 원본·소비자·관찰한 검사 결과가 연결된다.
- 코드 변경은 관련 런타임·타입 검사, 번들 변경은 빌드 결과가 확인된다.
- 공통 원본·package/tsconfig·API 변경 시 이 안내의 영향 부분을 재검토한다.
