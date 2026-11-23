# 프로젝트 TDD·회귀 검증

실행기 원본: [package.json](../../../../src/package.json)의 node:test + tsx.
Vitest/Jest나 별도 테스트 DB 서버로 가정하지 않는다.

## 명령·RED/GREEN
저장소 루트의 PowerShell 기준:
```powershell
Set-Location .\src
node --import tsx --test --test-name-pattern='관련 테스트 이름' test/store.test.ts
node --import tsx --test test/session-contract.test.ts test/mcp.test.ts
npm test
npm run typecheck
npm run build
```

- 대상 assertion 실패와 spawn EPERM·의존성 부재·잘못된 cwd를 구분한다. 후자는 업무 결함의 RED가 아니다.
- 재현한 테스트를 수정 후 같은 대상으로 실행한다. 타입 위반이 대상인 경우 의도된 typecheck 실패도 계약 증거다.
- npm test의 현재 파일 동시 실행 상한 2와 Runner의 실행 동시성은 별개다.
- [서버 설정](../../../../src/tsconfig.json)·[웹 설정](../../../../src/tsconfig.web.json)의 include는 앱/웹이다. test/*.test.ts까지 앱 tsc가 검사한다고 가정하지 않는다.

## 변경별 선택
| 변경 | 우선 대상 | 관찰할 결과 |
|---|---|---|
| DB·트랜잭션·상태 | store.test.ts, admin-service.test.ts | 원자성·revision·중복·이력 |
| 세션·면담·지침 | session-contract.test.ts, runner.test.ts | codex_id 유지·면담 격리·전달 |
| 직원 MCP | mcp.test.ts, session-contract.test.ts | SDK·HTTP 계약·권한 |
| 관리 MCP | admin-server.test.ts, admin-service.test.ts | 토큰·Origin/Host·동시 수정 |
| CLI·환경·종료 | runner.test.ts, runtime-config.test.ts | 자식 종료·토큰 회수·오류·UTF-8 |
| wake·회차 | scheduler.test.ts, store.test.ts | 중복 방지·복구 상한·시간대 |
| 정책·스킬 | governance.test.ts | 확정 버전·해시·과거 Run 불변 |
| 웹 폼 | server.test.ts와 변경 UI | escape·멱등 키·성공/실패·늦은 응답 |

## fixture
- [runner.test.ts](../../../../src/test/runner.test.ts)처럼 process.execPath와 codexArgsPrefix: [fakeScript]를 쓴다. Windows에서 shebang 파일을 실행 파일로 넘기지 않는다.
- 임시 SQLite·임시 작업 경로·loopback 임의 포트를 사용한다. 운영 .env를 자동 테스트에 로드하지 않는다.
- 자식 실행 fixture는 DB를 닫기 전에 await runner.shutdown() 등 기존 drain을 기다린다. 짧은 고정 sleep으로 종료를 추정하지 않는다.
- JSONL 한글 중간 바이트 분리 회귀를 유지하고 콘솔이 아니라 저장 events.content를 비교한다.
- 느린 cold start와 실제 실패를 구분한다. 무한 재시도나 시간 제한 완화만으로 검증을 대신하지 않는다.

## 실제 모델·UI
- [live-acceptance.mjs](../../../../src/test/live-acceptance.mjs)는 Codex 홈에 세션·로그를 만들고 사용량을 소비한다. 현재 요청의 승인 범위를 확인한 뒤 opt-in한다.
- 승인된 경우 AI_EMPLOYEE_LIVE_TEST=1, CODEX_LIVE_MODEL에 계정 지원 모델을 명시하고 npm run test:live를 쓴다. 합성 업무 결과는 별도 work/live-*에 남는다.
- 이전 GPT-5.6-Sol 성공·GPT-6 계열 거부는 당시 계정 기록이다. 오늘의 모델 지원으로 고정하지 않는다.
- [ui-smoke-server.mjs](../../../../src/test/ui-smoke-server.mjs)는 빌드 후 사용하는 메모리 DB 화면 fixture다. 실제 AI 응답 증거가 아니며 종료 후 해당 테스트 서버만 정리한다.
- 문서 변경에는 frontmatter·참조·문서 계약·UTF-8 검사만으로 충분한지 판단한다. 실제 모델 호출을 기본 완료 조건으로 삼지 않는다.

## 유지할 관련 회귀
[검증 결과](../../../../test-case/results.ko.md)에서 현재 변경과 관련된 것만 선택한다:
MCP 승인 자동 취소, 토큰 TTL/회수, 한글 분할, 면담 멱등 키, 과거 세션, 하위 Task 근거,
최종 수락과 보고 후 재위임 상태.
