# 직원용 MCP 운영 계약

## 접속과 권한
관리 AI·실무 AI의 Codex 실행에는 Runner가 `ai_employee` stdio 브리지와 실행별 토큰을 주입합니다. 내부 HTTP 주소는 `http://127.0.0.1:<MCP_PORT>/internal/mcp`이며 외부 Codex 운영용 `/mcp`와 다릅니다. 토큰을 사용자 프롬프트·스킬·문서에 저장하지 마세요.

비대화형 CLI에서 내부 업무 도구의 승인 요청이 자동 취소되지 않도록 `ai_employee` 서버에만 `default_tools_approval_mode="approve"`를 적용합니다. 외부 관리 도구나 임의 외부 MCP를 승인하는 설정이 아니며, 실행 샌드박스와 서버의 역할·대상·멱등성 검사는 그대로 적용됩니다. 면담 실행에는 이 MCP와 승인 설정을 제공하지 않습니다. 설정 형식은 [공식 MCP 문서](https://learn.chatgpt.com/docs/extend/mcp)를 참조하세요.

직원 토큰의 유효 기간은 해당 Run의 최대 실행 시간에 60초를 더한 범위이며, 완료·실패·취소 후 회수합니다. CLI 실패의 공개 오류 이벤트와 원인은 이력에 보존하되 토큰은 마스킹합니다.

먼저 `whoami({})`, `usage({})`를 호출합니다. `usage({tool:"task_delegate"})`는 실제 등록과 HTTP 검증이 공유하는 JSON 입력 스키마를 반환합니다. 계약 원본은 [internal-tools.ts](app/internal-tools.ts)입니다.

## 세션을 유지하는 위임 순서
1. `allowed_workers({})`로 허용된 실무자 ID를 조회합니다.
2. `session_list({worker_id:"실제 UUID"})`로 업무 세션을 조회합니다. 생략하면 본인 목록입니다. `nextCursor`가 있으면 같은 조건과 `cursor`로 이어서 조회합니다.
3. 일반 위임은 새 세션을 만들지 않습니다. `task_delegate`에서 `session_id`를 생략하면 현재 업무 세션을 이어갑니다. 과거 맥락을 선택하려면 목록의 준비된 업무 세션 ID를 명시합니다. 면담 세션·다른 직원 세션은 거부됩니다.
4. 정말 새 맥락이 필요할 때만 `session_create({worker_id:"실제 UUID",idempotency_key:"유일한 요청 키",label:"새 업무 맥락"})`를 호출합니다. 초기화가 성공해 실제 Codex ID를 받으면 현재 세션이 바뀌고 이전 세션은 보존됩니다. 모델·정책·스킬 설정 변경 권한은 제공하지 않습니다.
5. `task_delegate`에는 `work_order_id` 또는 `parent_task_id` 중 정확히 하나, 실무자 ID, 제목·목표·양의 가중치 완료 조건, 멱등 키가 필요합니다.
6. 반환된 `operationId`로 `operation_get({operation_id:"실제 UUID"})`를 조회합니다. 접수 응답은 업무 완료가 아닙니다. `jobs`·`runs`에서 대기/실행/완료/취소/확인 필요를 구분합니다.

`completed`는 CLI 실행이 종료됐다는 뜻입니다. 업무 결과는 `task_get`의 완료 조건·근거, 관리자 inbox 및 최종 보고로 따로 판단합니다. 연결이 끊겨도 Job은 DB에 남습니다. 같은 요청에는 같은 도구·입력·키를 재사용하고 결과 불명 실행을 새 키로 자동 재접수하지 마세요.

## 이력과 1on1
요청·AI 응답·공개 도구 결과는 세션 이벤트로 보존됩니다. 비공개 추론은 수집하지 않습니다. 사용자는 웹의 세션 대화 또는 관리 MCP `session_events`에서 조회합니다.

면담은 별도 지속 세션이며 업무 MCP가 없습니다. 면담의 매 메시지는 같은 면담 ID로 전달해야 합니다. 사용자가 확정한 지침만 웹의 **업무 방향에 적용** 또는 관리 MCP `interview_apply`로 업무 세션에 전달합니다. 면담 전체가 자동 공유되거나 기존 목표·권한 설정이 자동 변경되지는 않습니다.
