"""Judge with a subagent of the running agent session instead of a separate judge CLI (user's decision, 2026-12-22).

Prepares the same project copy, prompt and schema as ``goal_loop_tool.delegated_judging``, prints where they are, and
waits for the subagent to write its answer file. The answer is then recorded unchanged under ``claude-subagent``.

    python scripts/judge_with_subagent.py goal goal-180
    python scripts/judge_with_subagent.py aim aim-1
"""
import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from goal_loop_tool.delegated_judging import JudgingError, discover_project_database, judge_aim, judge_goal

AGENT = "claude-subagent"


def waiting_runner(minutes: float):
    def run(prompt, ws, schema, answer, log):
        paths = {"prompt": str(next(ws.root.glob("prompt-*.md"))), "schema": str(schema), "answer": str(answer)}
        print(json.dumps(paths, ensure_ascii=False), flush=True)
        deadline = time.monotonic() + minutes * 60
        while time.monotonic() < deadline:
            try:
                json.loads(answer.read_text(encoding="utf-8"))
                return
            except (OSError, ValueError):  # not written yet, or only partly
                time.sleep(2)
        raise JudgingError(f"{minutes:g}분 안에 subagent의 답이 없습니다: {answer}")
    return run


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("kind", choices=["goal", "aim"])
    parser.add_argument("id")
    parser.add_argument("--minutes", type=float, default=30)
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    database = discover_project_database(Path.cwd())
    if database is None:
        parser.error("프로젝트 journal을 찾을 수 없습니다.")
    judge = judge_goal if args.kind == "goal" else judge_aim
    try:
        result = judge(database, args.id, agent=AGENT, runner=waiting_runner(args.minutes))
    except JudgingError as error:
        parser.exit(2, f"judge_with_subagent: {error}\n")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
