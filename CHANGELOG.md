# 변경 기록

이 파일은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 형식을 따르고, 버전은 [Semantic Versioning](https://semver.org/lang/ko/)을 따릅니다.

## [0.1.0] - 미발행

첫 공개 준비 버전입니다.

### 추가

- 라이선스: Apache License 2.0(`LICENSE`, `NOTICE`).
- 기록 모델과 CLI(`goal-loop`): 목표(Aim)·하위 목표, 접근안(Proposal)과 달성 기준 접근안(`proposal-close --kind criteria`), 과제(Goal)와 완료 기준(Contract)·개정,
  실행(Attempt), 관찰 근거(Evidence)와 첨부·정정, 검증 판단(Verdict)과 재검토(Impact Review), 목표 달성 평가(Aim Evaluation), 보류·중단·포기 기록.
- 프로젝트별 기록: `project-init`으로 프로젝트 폴더 안 `.goal-loop/`에 기록하고, `where`로 어떤 기록을 쓰는지 확인합니다.
  `--agents claude,codex`는 goal-loop 스킬과 `CLAUDE.md`·`AGENTS.md`의 Goal Loop 절을, `--judge`는 `goal-loop-judge`의 기본 판정자(`.goal-loop/judging.json`의 `judge`)를,
  `--glm-env-ps1`은 GLM 연결(`.goal-loop/judges.json`)을 함께 준비합니다.
  `CLAUDE.md`가 `@AGENTS.md`를 가져오면 `AGENTS.md`에 두 에이전트를 함께 적은 절 하나만 두고, 직접 쓴 Goal Loop 지침이 있는 파일에는 절을 덧붙이지 않고 경고하며,
  예전에 배포한 판 그대로인 스킬 파일은 새 판으로 바꿉니다(배포 판 해시는 `agent_files/released-skill-hashes.json`, `scripts/update_released_skill_hashes.py`로 갱신).
- 목표 달성 기준 개정(`aim-criteria-revise`): 진행 중인 목표의 기준(criteria로 닫은 접근안)을 새 기준으로 바꾸고, 이전 기준은 지우지 않고 대체되었다고 표시합니다.
  결정자와 이유를 저널(`AimCriteriaRevised`)에 남기고, `ui-projection` schema 19의 `criteria_superseded_by_proposal_id`와 위임 평가의 '기준 변경 이력'이 현재 기준과 이전 기준을 구분합니다.
- 사람이 읽는 진행 상태(`overview`): 목표 트리, 과제 상태, 지금 할 일을 한국어 텍스트로 보여 주고, `--aim`, `--all`, `--watch N`을 받습니다.
- 브라우저 화면(`ui`): 확장이나 Node 없이 앱과 같은 화면을 `127.0.0.1`에서 읽기 전용으로 띄웁니다(화면 번들은 패키지 데이터 `web_files/`, `ui`의 `npm run build:web`으로 생성).
  전역 옵션 `--keep-checkpoint`는 오래된 projection checkpoint를 갱신하지 않고 읽습니다(`overview`와 `ui`가 씀).
- 첨부 검사: 화면은 첨부 복사본이 있는지만 폴더 목록으로 확인하고, 내용이 기록할 때와 같은지는 `doctor`가 검사해 `damaged_attachments`로 알립니다.
  화면을 열 때마다 모든 첨부를 읽으면 느린 디스크에서 확장의 제한 시간(120초)을 넘길 수 있었습니다. 저널 파일도 열기 전에 한 번에 읽어 같은 상황에서 기다리는 시간을 줄였습니다.
- 읽기 전용 투영: `next`, `status`, `activity`, `reviews`, `admission`, `ui-projection`(schema 19), `memory-draft`.
- 과제 연결: 상위 과제(`goal-parent-add`), 선행 과제(`goal-dependency-add`), 실행을 막지 않고 흐름만 남기는 이어받음(`goal-follow-add`, 목표가 달라도 연결 가능).
- 위임 판정(`goal-loop-judge`): 실행하지 않은 에이전트(Codex CLI, Claude CLI, Claude CLI로 연결한 다른 모델)가 프로젝트 사본에서 판정하고, 그 답을 그대로 기록합니다.
- 데스크톱 앱(Tauri, 한국어 화면): 목표 → 접근안 → 과제 그래프와 배치·필터, ID 검색(Ctrl+K), 지금 할 일 안내, 검토함과 실행 대기함, 창이 다시 활성화될 때 기록 다시 읽기.
- '지금 할 일' 화면(앱, 확장, 브라우저 화면 공통): 먼저 할 일 하나와 확인이 필요한 일, 이어서 할 일, 기다리는 일을 보여 주고, 목표 상세에서 과제 추가부터 달성 평가까지 이어서 기록합니다.
  기록 규칙은 대시보드와 같고, 마지막으로 쓴 화면이 다시 열 때 첫 화면이 됩니다.
- VS Code 확장(`vscode/`): `.goal-loop/journal.sqlite3`를 클릭하면 데스크톱 앱과 같은 화면을 편집기 탭에 열고, 같은 범위의 기록 변경을 합니다. Remote SSH에서는 서버 쪽에서 실행됩니다.
- 선택 연결:
  - AI_ORCHESTRATION(AO): 과제를 AO에서 실행하고(`ao-attempt-start`, `runtime-worker`) 결과를 근거로 가져오며(`ao-import`), 앱에서 AO 실행 내역을 봅니다.
  - Memory Tool: 판정이 생기면 타임라인 기록 초안을 제안하고, 기록을 인용한 타임라인 줄과 참조 문서를 앱에서 봅니다(Memory Tool 기본 폴더 설정을 따름).
- 실행 대기함(Runtime outbox): `codex_exec.v1`, `claude_print.v1`, `ao_cli.v1` 요청의 명시적 전달·확인.
