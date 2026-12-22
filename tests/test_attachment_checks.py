"""Screens check only that attachment copies exist; doctor compares their contents."""
import json
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from goal_loop_tool import ContractDraft
from goal_loop_tool.model import AttemptOutcome, GoalIdentity
from goal_loop_tool.persistent import PersistentGoalLoop
from goal_loop_tool.persistent_cli import main
from goal_loop_tool.project import artifacts_dir_for, init_project
from goal_loop_tool.repository import SqliteEventRepository


def run(database, *args):
    output = StringIO()
    with redirect_stdout(output):
        main(["--database", str(database), *args])
    return json.loads(output.getvalue().splitlines()[-1])


class AttachmentCheckTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name).resolve()
        self.database = init_project(root)[0]
        loop = PersistentGoalLoop(SqliteEventRepository(self.database))
        aim = loop.create_aim("Keep outputs")
        proposal = loop.create_proposal(aim.id, "Attach them")
        goal = loop.accept_proposal(proposal.id, GoalIdentity(aim.id, "An attached log", "produce"),
                                    ContractDraft("scope", "criterion", "verification"), idempotency_key="attachment-check")
        attempt = loop.start_attempt(goal.id, 1, "claude", "run")
        loop.complete_attempt(attempt.id, AttemptOutcome.SUCCEEDED)
        log = root / "log.txt"
        log.write_text("115 passed", encoding="utf-8")
        self.evidence = run(self.database, "evidence-record", attempt.id, "claude", "ran", "--attach", str(log))
        self.copy = artifacts_dir_for(self.database) / self.evidence["attachments"][0]["sha256"] / "log.txt"

    def shown(self):
        return run(self.database, "ui-projection")["evidence"][0]["attachments"][0]["status"]

    def test_projection_reports_copies_without_reading_them(self):
        with patch("goal_loop_tool.project._digest", side_effect=AssertionError("read an attachment")):
            self.assertEqual(self.shown(), "preserved")
            self.copy.unlink(); self.copy.parent.rmdir()
            self.assertEqual(self.shown(), "missing")

    def test_doctor_compares_contents(self):
        self.assertEqual(run(self.database, "doctor")["damaged_attachments"], [])
        self.copy.write_text("tampered", encoding="utf-8")
        damaged = run(self.database, "doctor")["damaged_attachments"]
        self.assertEqual([(item["evidence_id"], item["name"], item["status"]) for item in damaged], [(self.evidence["id"], "log.txt", "changed")])
        self.copy.unlink()
        self.assertEqual(run(self.database, "doctor")["damaged_attachments"][0]["status"], "missing")


if __name__ == "__main__":
    unittest.main()
