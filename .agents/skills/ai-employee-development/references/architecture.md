# 코드 지도와 상태 흐름

확인 기준: 2026-11-23 저장소 파일. 새 권한·구성 계층이 아니라 탐색 지도다.
원본이 바뀌면 현재 파일을 우선 확인한다.

## 기술·진입점
- [package.json](../../../../src/package.json): Node.js >=24, ESM, node:sqlite, MCP SDK, Zod, cron-parser. 설치 버전은 잠금 파일도 확인한다.
- [main.ts](../../../../src/app/main.ts): 환경·경로 검증, 활성 리스너 준비 후 Runner/Scheduler 시작, 종료 drain 후 DB 닫기.
- [runtime-config.ts](../../../../src/app/runtime-config.ts): 포트·토큰 형식, 경로, native codex.exe 탐색, 자식 환경 허용 목록.
- [실행 안내](../../../../src/README.md)는 운영자 안내다. 이 파일에 같은 설정 매뉴얼을 복사하지 않는다.

## 모듈 지도
| 원본 | 구현 책임 | 주된 테스트 |
|---|---|---|
| [domain.ts](../../../../src/app/domain.ts) | 스킬 정규화·진척도·재시도·Codex 인수 | domain.test.ts |
| [db.ts](../../../../src/app/db.ts) | DDL·PRAGMA·기존 DB 호환 | store.test.ts 및 변경별 검사 |
| [store.ts](../../../../src/app/store.ts) | 업무 트랜잭션·멱등성·세션·Job·Run·이력 | store.test.ts, session-contract.test.ts |
| [maintenance.ts](../../../../src/app/maintenance.ts) | 관리 수정·보관·복원·Job 제어 | admin-service.test.ts |
| [governance.ts](../../../../src/app/governance.ts) | 정책·Run 스냅샷·MCP 지표 | governance.test.ts |
| [runner.ts](../../../../src/app/runner.ts) | CLI·resume·JSONL·취소·토큰 | runner.test.ts, runtime-config.test.ts |
| [scheduler.ts](../../../../src/app/scheduler.ts) | cron wake·계속 업무 회차 | scheduler.test.ts, store.test.ts |
| [server.ts](../../../../src/app/server.ts) | 웹 API·직원 내부 HTTP | server.test.ts, port-separation.test.ts |
| [internal-tools.ts](../../../../src/app/internal-tools.ts), [mcp.ts](../../../../src/app/mcp.ts) | 직원 계약·stdio 브리지 | mcp.test.ts, session-contract.test.ts |
| [admin-service.ts](../../../../src/app/admin-service.ts), [admin-server.ts](../../../../src/app/admin-server.ts) | 관리 카탈로그·Streamable HTTP | admin-service.test.ts, admin-server.test.ts |
| [log-reader.ts](../../../../src/app/log-reader.ts) | 허용 위치의 공개 이벤트 재색인 | log-reader.test.ts |
| [web/app.ts](../../../../src/web/app.ts) | 운영 화면·폼·인증 API·화면 갱신 | 관련 HTTP 검사·변경 UI 확인 |

테스트 위치는 [src/test](../../../../src/test)다.
src/public은 정적 파일이고 public/app.js는 빌드 출력이다. CSS·HTML 변경은 해당 실제 원본을 확인한다.

## 실행 경로
```text
웹 또는 외부 관리 MCP
  → Store/AdminService 검증
  → Operation·Job 영속 접수 → Runner·Run
  → Codex exec 또는 exec resume
  → 직원 stdio MCP → 내부 HTTP → Store
  → 공개 events·Task 근거·결과·관리자 inbox
  → 관리자 보고·수락 → 사용자 조회
```

Operation·Job·Run·Task·WorkOrder의 상태는 [Store](../../../../src/app/store.ts)에서 각각 확인한다.
completed라는 한 문자열로 모든 업무 완료를 판정하지 않는다.

## 인수인계
이전 기록은 [work/progress.ko.md](../../../../work/progress.ko.md), 요구와 범위는 [테스트 사양](../../../../test-case/acceptance-spec.ko.md),
과거 실행 증거는 [검증 결과](../../../../test-case/results.ko.md)에 있다.
이전 로그를 새 실행의 통과 결과로 보고하지 않는다.
필요한 경우 기존 기록에 변경·검증·미실행 항목·다음 조치만 남기며 모든 수정에 새 이력 파일을 요구하지 않는다.
