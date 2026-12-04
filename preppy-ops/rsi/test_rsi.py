#!/usr/bin/env python3
"""Tests for the zero-token RSI scripts."""

from __future__ import annotations

import contextlib
import io
import json
import subprocess
import sys
import unittest
from datetime import date
from pathlib import Path


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

import rsi_capture  # noqa: E402
import rsi_compile  # noqa: E402
import rsi_lint  # noqa: E402
import rsi_scoreboard  # noqa: E402


DICT_ROOT = ROOT.parent / "dictionaries"
TODAY = date(2026, 12, 4)


def write_dict(directory: Path, name: str, text: str) -> None:
    path = directory / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class LintTests(unittest.TestCase):
    def test_real_dictionaries_pass(self) -> None:
        report = rsi_lint.lint_tree(DICT_ROOT, TODAY)
        self.assertEqual(report.violations, [], msg=json.dumps([issue.as_dict() for issue in report.violations]))
        self.assertGreaterEqual(len(report.files), 18)
        self.assertTrue(all(int(summary["lines"]) <= 120 for summary in report.files))

    def test_skill_index_matches_dictionaries(self) -> None:
        index = json.loads((ROOT / "skill-index.json").read_text(encoding="utf-8"))
        report = rsi_lint.lint_tree(DICT_ROOT, TODAY)
        self.assertEqual(len(index["dictionaries"]), len(report.files))
        by_path = {row["path"]: row for row in index["dictionaries"]}
        for summary in report.files:
            key = f"preppy-ops/dictionaries/{summary['path']}"
            self.assertIn(key, by_path)
            self.assertEqual(by_path[key]["lines"], summary["lines"])
            self.assertEqual(by_path[key]["entries"], summary["entries"])

    def test_line_cap_and_rule_shape(self) -> None:
        folder = Path("/tmp/rsi-lint-negative")
        long_body = "\n".join(["# Long"] + [f"line {index}" for index in range(121)])
        write_dict(folder, "gaby/approvals.md", long_body + "\n")
        write_dict(
            folder,
            "gaby/gmail.md",
            "\n".join(
                [
                    "RULE shared.dup | hits 0 | added 2026-12-04 | test t-dup",
                    "Must stay unique.",
                    "",
                    "RULE gaby.empty-test | hits 0 | added 2026-12-04 | test",
                    "Must never skip the test id.",
                    "",
                    "RULE gaby.long-body | hits 1 | added 2026-12-04 | test t-long",
                    "Must keep the body short.",
                    "Never add a third line.",
                    "This third line is too much.",
                    "",
                    "RULE gaby.no-modal | hits 0 | added 2026-12-04 | test t-modal",
                    "Keep the sentence descriptive only.",
                    "",
                    "FACT shared.old | verified 2026-01-01 | source https://example.com/old",
                    "An old fact.",
                    "",
                    "FACT shared.bad | verified not-a-date | source",
                    "Broken fact.",
                ]
            )
            + "\n",
        )
        write_dict(
            folder,
            "reed/jobber-api.md",
            "\n".join(
                [
                    "RULE shared.dup | hits 2 | added 2026-12-04 | test t-dup-2",
                    "Must stay unique across dictionaries.",
                ]
            )
            + "\n",
        )
        report = rsi_lint.lint_tree(folder, TODAY)
        messages = " ".join(issue.message for issue in report.violations)
        self.assertIn("cap is 120", messages)
        self.assertIn("RULE requires test", messages)
        self.assertIn("at most 2 lines", messages)
        self.assertIn("must or never", messages)
        self.assertIn("duplicate id", messages)
        self.assertTrue(any("verified date" in issue.message or "source" in issue.message for issue in report.violations))
        self.assertTrue(any(issue.entry_id == "shared.old" for issue in report.warnings))
        with contextlib.redirect_stdout(io.StringIO()):
            code = rsi_lint.main(["--root", str(folder), "--json", "--today", "2026-12-04"])
        self.assertEqual(code, 1)

    def test_old_fact_warns_without_failing(self) -> None:
        folder = Path("/tmp/rsi-lint-warn")
        write_dict(
            folder,
            "penny/google-ads.md",
            "\n".join(
                [
                    "FACT penny.old | verified 2026-01-01 | source https://example.com/ads",
                    "Offline uploads moved.",
                    "",
                    "RULE penny.keep | hits 0 | added 2026-12-04 | test t-keep",
                    "Must keep the Data Manager path.",
                ]
            )
            + "\n",
        )
        report = rsi_lint.lint_tree(folder, TODAY)
        self.assertEqual(report.violations, [])
        self.assertEqual(len(report.warnings), 1)
        with contextlib.redirect_stdout(io.StringIO()):
            code = rsi_lint.main(["--root", str(folder), "--today", "2026-12-04"])
        self.assertEqual(code, 0)

    def test_help_exits_zero(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(ROOT / "rsi_lint.py"), "--help"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0)
        self.assertIn("120", completed.stdout)


class CaptureTests(unittest.TestCase):
    def test_redacts_pii_and_keeps_business_phone(self) -> None:
        raw = "Email ada@example.com, call 305-555-0199 or 305-414-0305. Unit 12B. sk_live_abc123secret Bearer ya29.token"
        scrubbed = rsi_capture.redact_text(raw)
        self.assertNotIn("ada@example.com", scrubbed)
        self.assertNotIn("305-555-0199", scrubbed)
        self.assertNotIn("12B", scrubbed)
        self.assertNotIn("sk_live_abc123secret", scrubbed)
        self.assertNotIn("ya29.token", scrubbed)
        self.assertIn("305-414-0305", scrubbed)
        self.assertIn("[email]", scrubbed)
        self.assertIn("[phone]", scrubbed)
        self.assertIn("[unit]", scrubbed)
        self.assertIn("[secret]", scrubbed)

    def test_diff_stats_and_jsonl_are_scrubbed(self) -> None:
        folder = Path("/tmp/rsi-capture-logs")
        if folder.exists():
            for child in folder.glob("*.jsonl"):
                child.unlink()
        before = "Hello ada@example.com.\nBest,"
        after = "Hello. Call or text 305-414-0305."
        stats = rsi_capture.edit_stats(before, after)
        self.assertGreater(stats["chars_changed"], 0)
        self.assertEqual(rsi_capture.signoff_flag(before, after), "removed")
        record = rsi_capture.capture_draft_edit(folder, before=before, after=after, template="yes", outbox_id="ob1")
        self.assertNotIn("ada@example.com", json.dumps(record))
        self.assertIn("305-414-0305", str(record["diff"]))
        self.assertFalse(record["dash_flag"])
        dashed = rsi_capture.capture_draft_edit(folder, before="Hello", after="Hello \u2014 there", template="yes")
        self.assertTrue(dashed["dash_flag"])
        rsi_capture.capture_lesson(
            folder,
            lesson_id="L1",
            agent="gaby",
            domain="gmail",
            lesson_type="failure",
            trigger="mail to ada@example.com",
            rule="Must never log the address.",
        )
        rsi_capture.capture_preflight(folder, reason_code="sending_disabled", source="ops_send", blocked=True)
        blob = (folder / "lessons.jsonl").read_text(encoding="utf-8") + (folder / "draft-edits.jsonl").read_text(encoding="utf-8")
        self.assertNotIn("ada@example.com", blob)
        self.assertIn("sending_disabled", (folder / "metrics.jsonl").read_text(encoding="utf-8"))

    def test_capture_help(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(ROOT / "rsi_capture.py"), "--help"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0)
        self.assertIn("draft-edit", completed.stdout)


class CompileTests(unittest.TestCase):
    def test_dedupe_archive_graduate_and_clusters(self) -> None:
        folder = Path("/tmp/rsi-compile")
        logs = folder / "logs"
        logs.mkdir(parents=True, exist_ok=True)
        for child in logs.glob("*.jsonl"):
            child.unlink()
        write_dict(
            folder / "dictionaries",
            "reed/webhook-contracts.md",
            "\n".join(
                [
                    "RULE webhook.old-zero | hits 0 | added 2026-11-01 | test t-old",
                    "Must archive a silent rule.",
                    "",
                    "RULE webhook.fresh-zero | hits 0 | added 2026-12-01 | test t-fresh",
                    "Must keep a new rule.",
                    "",
                    "RULE webhook.hot | hits 3 | added 2026-12-01 | test t-hot",
                    "Must graduate a rule that keeps firing.",
                    "",
                    "RULE webhook.warm | hits 2 | added 2026-11-01 | test t-warm",
                    "Must wait until the third hit.",
                    "",
                    "FACT webhook.stale | verified 2026-08-01 | source docs/old.md",
                    "Recheck this fact.",
                    "",
                    "FACT webhook.fresh | verified 2026-12-01 | source docs/new.md",
                    "This fact is current.",
                    "",
                    "QUIRK webhook.quiet | hits 0 | added 2026-10-01",
                    "Symptom: nobody hit it. Fix: archive it.",
                ]
            )
            + "\n",
        )
        rsi_capture.capture_lesson(
            logs,
            lesson_id="L1",
            agent="reed",
            domain="webhook",
            lesson_type="failure",
            trigger="double fire",
            rule="Dedupe the invoice.",
            status="candidate",
        )
        rsi_capture.capture_lesson(
            logs,
            lesson_id="L1b",
            agent="reed",
            domain="webhook",
            lesson_type="failure",
            trigger="double fire again",
            rule="Dedupe the invoice.",
            status="verified",
        )
        rsi_capture.capture_draft_edit(logs, before="A", after="B", template="yes")
        rsi_capture.capture_draft_edit(logs, before="A", after="C", template="yes")
        rsi_capture.capture_draft_edit(logs, before="A", after="D", template="coi_hold")
        packet = rsi_compile.compile_packet(folder / "dictionaries", logs, TODAY)
        self.assertEqual(packet["lesson_rows_in"], 2)
        self.assertEqual(packet["lesson_rows_out"], 1)
        self.assertEqual(packet["lessons"][0]["status"], "verified")
        archive_ids = {row["id"] for row in packet["archive"]}
        self.assertIn("webhook.old-zero", archive_ids)
        self.assertIn("webhook.quiet", archive_ids)
        self.assertNotIn("webhook.fresh-zero", archive_ids)
        graduate_ids = {row["id"] for row in packet["graduate"]}
        self.assertEqual(graduate_ids, {"webhook.hot"})
        reverify_ids = {row["id"] for row in packet["reverify"]}
        self.assertEqual(reverify_ids, {"webhook.stale"})
        clusters = {row["template"]: row["count"] for row in packet["edit_clusters"]}
        self.assertEqual(clusters["yes"], 2)
        self.assertEqual(clusters["coi_hold"], 1)
        self.assertIn("webhook.hot", packet["markdown"])


class ScoreboardTests(unittest.TestCase):
    def test_five_metrics_from_snapshot(self) -> None:
        snapshot = {
            "metrics": [
                {"kind": "approval", "first_pass": True},
                {"kind": "approval", "first_pass": True},
                {"kind": "approval", "first_pass": False},
                {"kind": "approval", "first_pass": False},
                {"kind": "preflight", "reason_code": "sending_disabled", "blocked": True},
                {"kind": "preflight", "reason_code": "sending_disabled", "blocked": True},
                {"kind": "preflight", "reason_code": "coi_hold", "blocked": True},
                {"kind": "preflight", "reason_code": "ok", "blocked": False},
            ],
            "lessons": [
                {"status": "candidate"},
                {"status": "verified"},
                {"status": "promoted"},
                {"status": "graduated"},
            ],
            "dictionaries": [{"lines": 10}, {"lines": 130}],
        }
        scored = rsi_scoreboard.scoreboard(snapshot=snapshot)
        self.assertEqual(scored["first_pass_approval_rate"], 0.5)
        block = scored["repeat_failure_preflight_block_rate"]
        self.assertEqual(block["preflight_block_rate"], 0.75)
        self.assertEqual(block["repeat_failure_rate"], 0.3333)
        self.assertEqual(scored["rules_graduated_to_code"], 1)
        self.assertEqual(scored["lessons_captured_to_verified_rate"], 0.75)
        health = scored["dictionary_size_budget_health"]
        self.assertEqual(health["files"], 2)
        self.assertEqual(health["over_cap"], 1)
        self.assertFalse(health["healthy"])
        self.assertEqual(health["utilization"], round(140 / 240, 4))

    def test_empty_rates_are_null_and_live_health_is_within_cap(self) -> None:
        scored = rsi_scoreboard.scoreboard(snapshot={"metrics": [], "lessons": []}, dict_root=DICT_ROOT)
        self.assertIsNone(scored["first_pass_approval_rate"])
        self.assertIsNone(scored["repeat_failure_preflight_block_rate"]["preflight_block_rate"])
        self.assertIsNone(scored["lessons_captured_to_verified_rate"])
        self.assertEqual(scored["rules_graduated_to_code"], 0)
        self.assertTrue(scored["dictionary_size_budget_health"]["healthy"])

    def test_scoreboard_help(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(ROOT / "rsi_scoreboard.py"), "--help"],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0)
        self.assertIn("snapshot", completed.stdout)


if __name__ == "__main__":
    unittest.main()
