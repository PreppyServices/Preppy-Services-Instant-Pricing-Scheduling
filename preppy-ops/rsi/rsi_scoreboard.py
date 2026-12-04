#!/usr/bin/env python3
"""Five weekly RSI metrics from JSONL logs or a JSON snapshot. Pure Python 3 stdlib."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from rsi_lint import LINE_CAP, default_dict_root, lint_tree


PROMOTED = {"verified", "promoted", "graduated"}


def default_log_root() -> Path:
    return Path(__file__).resolve().parent


def read_jsonl(path: Path) -> list[dict[str, object]]:
    if not path.is_file():
        return []
    rows: list[dict[str, object]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        parsed = json.loads(line)
        if isinstance(parsed, dict):
            rows.append(parsed)
    return rows


def ratio(numerator: int, denominator: int) -> float | None:
    if denominator == 0:
        return None
    return round(numerator / denominator, 4)


def load_inputs(log_root: Path | None, snapshot: dict[str, object] | None) -> tuple[list[dict[str, object]], list[dict[str, object]], list[dict[str, object]] | None]:
    if snapshot is not None:
        metrics = snapshot.get("metrics") if isinstance(snapshot.get("metrics"), list) else []
        lessons = snapshot.get("lessons") if isinstance(snapshot.get("lessons"), list) else []
        dictionaries = snapshot.get("dictionaries") if isinstance(snapshot.get("dictionaries"), list) else None
        return list(metrics), list(lessons), dictionaries  # type: ignore[arg-type]
    root = log_root or default_log_root()
    return read_jsonl(root / "metrics.jsonl"), read_jsonl(root / "lessons.jsonl"), None


def dictionary_health(dict_root: Path | None, snapshot_dictionaries: list[dict[str, object]] | None) -> dict[str, object]:
    if snapshot_dictionaries is not None:
        lines = [int(row.get("lines") or 0) for row in snapshot_dictionaries]
    else:
        report = lint_tree(dict_root or default_dict_root())
        lines = [int(summary["lines"]) for summary in report.files]
    file_count = len(lines)
    total = sum(lines)
    over_cap = sum(1 for count in lines if count > LINE_CAP)
    budget = file_count * LINE_CAP
    return {
        "files": file_count,
        "lines": total,
        "line_cap": LINE_CAP,
        "over_cap": over_cap,
        "max_lines": max(lines) if lines else 0,
        "utilization": ratio(total, budget),
        "healthy": file_count > 0 and over_cap == 0,
    }


def score_metrics(
    metrics: list[dict[str, object]],
    lessons: list[dict[str, object]],
    health: dict[str, object],
) -> dict[str, object]:
    approvals = [row for row in metrics if row.get("kind") == "approval"]
    first_pass = sum(1 for row in approvals if row.get("first_pass") is True)
    preflight = [row for row in metrics if row.get("kind") == "preflight"]
    blocked = [row for row in preflight if row.get("blocked") is True]
    seen: set[str] = set()
    repeats = 0
    for row in blocked:
        code = str(row.get("reason_code") or "")
        if code in seen:
            repeats += 1
        elif code:
            seen.add(code)
    promoted = sum(1 for row in lessons if str(row.get("status") or "") in PROMOTED)
    graduated = sum(1 for row in lessons if str(row.get("status") or "") == "graduated")
    return {
        "first_pass_approval_rate": ratio(first_pass, len(approvals)),
        "repeat_failure_preflight_block_rate": {
            "repeat_failure_rate": ratio(repeats, len(blocked)),
            "preflight_block_rate": ratio(len(blocked), len(preflight)),
            "blocked": len(blocked),
            "preflight_events": len(preflight),
            "repeat_failures": repeats,
        },
        "rules_graduated_to_code": graduated,
        "dictionary_size_budget_health": health,
        "lessons_captured_to_verified_rate": ratio(promoted, len(lessons)),
    }


def scoreboard(log_root: Path | None = None, snapshot: dict[str, object] | None = None, dict_root: Path | None = None) -> dict[str, object]:
    metrics, lessons, dictionaries = load_inputs(log_root, snapshot)
    health = dictionary_health(dict_root, dictionaries)
    return score_metrics(metrics, lessons, health)


def load_snapshot(path: Path | None) -> dict[str, object] | None:
    if path is None:
        return None
    parsed = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("snapshot must be a JSON object")
    return parsed


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rsi_scoreboard",
        description="Compute the five weekly RSI metrics from JSONL logs or a JSON snapshot.",
    )
    parser.add_argument("--log-root", type=Path, default=None)
    parser.add_argument("--dict-root", type=Path, default=None)
    parser.add_argument("--snapshot", type=Path, default=None, help="Optional JSON snapshot instead of JSONL logs.")
    parser.add_argument("--json", action="store_true", help="Print the five metrics as JSON.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    payload = scoreboard(args.log_root, load_snapshot(args.snapshot), args.dict_root)
    print(json.dumps(payload, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
