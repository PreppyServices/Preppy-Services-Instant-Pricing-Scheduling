#!/usr/bin/env python3
"""Build the Monday RSI packet from dictionaries and JSONL logs. Pure Python 3 stdlib."""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path

from rsi_lint import Entry, default_dict_root, lint_tree, parse_date


ARCHIVE_DAYS = 28
GRADUATE_HITS = 3
STALE_FACT_DAYS = 90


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


def age_days(raw: str | None, today: date) -> int | None:
    if not raw:
        return None
    parsed = parse_date(raw)
    if parsed is None:
        return None
    return (today - parsed).days


def dedupe_lessons(lessons: list[dict[str, object]]) -> list[dict[str, object]]:
    grouped: dict[tuple[str, str, str], dict[str, object]] = {}
    for lesson in lessons:
        key = (
            str(lesson.get("agent") or ""),
            str(lesson.get("domain") or ""),
            str(lesson.get("rule") or "").strip().lower(),
        )
        current = grouped.get(key)
        if current is None:
            copy = dict(lesson)
            copy["copies"] = 1
            grouped[key] = copy
            continue
        current["copies"] = int(current.get("copies") or 1) + 1
        rank = {"candidate": 0, "verified": 1, "promoted": 2, "graduated": 3}
        if rank.get(str(lesson.get("status")), 0) >= rank.get(str(current.get("status")), 0):
            copies = current["copies"]
            current.clear()
            current.update(lesson)
            current["copies"] = copies
    return list(grouped.values())


def archive_candidates(entries: list[Entry], today: date) -> list[dict[str, object]]:
    flagged = []
    for entry in entries:
        if entry.kind not in ("RULE", "QUIRK"):
            continue
        if entry.hits != 0:
            continue
        age = age_days(entry.added, today)
        if age is not None and age >= ARCHIVE_DAYS:
            flagged.append(
                {
                    "id": entry.entry_id,
                    "kind": entry.kind,
                    "path": entry.path,
                    "added": entry.added,
                    "hits": entry.hits,
                    "age_days": age,
                }
            )
    return flagged


def graduation_candidates(entries: list[Entry]) -> list[dict[str, object]]:
    flagged = []
    for entry in entries:
        if entry.kind != "RULE" or entry.hits is None:
            continue
        if entry.hits >= GRADUATE_HITS:
            flagged.append(
                {
                    "id": entry.entry_id,
                    "path": entry.path,
                    "hits": entry.hits,
                    "test": entry.test_id,
                }
            )
    return flagged


def stale_facts(entries: list[Entry], today: date) -> list[dict[str, object]]:
    flagged = []
    for entry in entries:
        if entry.kind != "FACT":
            continue
        age = age_days(entry.verified, today)
        if age is not None and age > STALE_FACT_DAYS:
            flagged.append(
                {
                    "id": entry.entry_id,
                    "path": entry.path,
                    "verified": entry.verified,
                    "source": entry.source,
                    "age_days": age,
                }
            )
    return flagged


def cluster_edits(edits: list[dict[str, object]]) -> list[dict[str, object]]:
    grouped: dict[str, list[dict[str, object]]] = defaultdict(list)
    for edit in edits:
        grouped[str(edit.get("template") or "unknown")].append(edit)
    clusters = []
    for template, rows in sorted(grouped.items()):
        clusters.append(
            {
                "template": template,
                "count": len(rows),
                "chars_changed": sum(int(row.get("chars_changed") or 0) for row in rows),
                "signoff_flags": sorted({str(row.get("signoff_flag") or "unchanged") for row in rows}),
                "dash_flags": sum(1 for row in rows if row.get("dash_flag") is True),
            }
        )
    return clusters


def top_reason_codes(metrics: list[dict[str, object]], limit: int = 10) -> list[dict[str, object]]:
    grouped: dict[str, list[dict[str, object]]] = defaultdict(list)
    for row in metrics:
        if row.get("kind") != "preflight":
            continue
        grouped[str(row.get("reason_code") or "unknown")].append(row)
    ranked = sorted(grouped.items(), key=lambda item: (-len(item[1]), item[0]))[:limit]
    payload = []
    for code, rows in ranked:
        examples = []
        for row in rows[:3]:
            examples.append({"source": row.get("source"), "captured_at": row.get("captured_at"), "blocked": row.get("blocked")})
        payload.append({"reason_code": code, "count": len(rows), "examples": examples})
    return payload


def render_markdown(packet: dict[str, object]) -> str:
    lines = [
        "# Monday RSI packet",
        "",
        f"Date: {packet['today']}",
        "",
        "## Reason codes",
        "",
    ]
    reasons = packet["reason_codes"]
    if not reasons:
        lines.append("No pre-flight reason codes in this window.")
    else:
        for row in reasons:  # type: ignore[union-attr]
            lines.append(f"- {row['reason_code']}: {row['count']}")
    lines.extend(["", "## Archive (0 hits, 28 days or older)", ""])
    archive = packet["archive"]
    if not archive:
        lines.append("None.")
    else:
        for row in archive:  # type: ignore[union-attr]
            lines.append(f"- {row['id']} ({row['path']}, {row['age_days']} days)")
    lines.extend(["", "## Graduate to code (RULE hits 3 or more)", ""])
    graduate = packet["graduate"]
    if not graduate:
        lines.append("None.")
    else:
        for row in graduate:  # type: ignore[union-attr]
            lines.append(f"- {row['id']} hits {row['hits']} test {row['test']}")
    lines.extend(["", "## Re-verify facts (older than 90 days)", ""])
    stale = packet["reverify"]
    if not stale:
        lines.append("None.")
    else:
        for row in stale:  # type: ignore[union-attr]
            lines.append(f"- {row['id']} verified {row['verified']}")
    lines.extend(["", "## Joe draft edit clusters", ""])
    clusters = packet["edit_clusters"]
    if not clusters:
        lines.append("None.")
    else:
        for row in clusters:  # type: ignore[union-attr]
            lines.append(f"- {row['template']}: {row['count']} edits, {row['chars_changed']} chars changed")
    lines.extend(["", "## Deduped lessons", ""])
    lessons = packet["lessons"]
    if not lessons:
        lines.append("None.")
    else:
        for row in lessons:  # type: ignore[union-attr]
            lines.append(f"- {row.get('id')} {row.get('agent')} {row.get('type')} {row.get('status')} copies {row.get('copies')}")
    lines.append("")
    return "\n".join(lines)


def compile_packet(dict_root: Path, log_root: Path, today: date | None = None) -> dict[str, object]:
    today = today or date.today()
    report = lint_tree(dict_root, today)
    lessons = dedupe_lessons(read_jsonl(log_root / "lessons.jsonl"))
    metrics = read_jsonl(log_root / "metrics.jsonl")
    edits = read_jsonl(log_root / "draft-edits.jsonl")
    packet: dict[str, object] = {
        "today": today.isoformat(),
        "lessons": lessons,
        "lesson_rows_in": len(read_jsonl(log_root / "lessons.jsonl")),
        "lesson_rows_out": len(lessons),
        "archive": archive_candidates(report.entries, today),
        "graduate": graduation_candidates(report.entries),
        "reverify": stale_facts(report.entries, today),
        "edit_clusters": cluster_edits(edits),
        "reason_codes": top_reason_codes(metrics),
        "wins": [row for row in lessons if row.get("type") == "win"][:3],
    }
    packet["markdown"] = render_markdown(packet)
    return packet


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rsi_compile",
        description="Deduplicate lessons and write the Monday RSI packet.",
    )
    parser.add_argument("--dict-root", type=Path, default=None)
    parser.add_argument("--log-root", type=Path, default=None)
    parser.add_argument("--out", type=Path, default=None, help="Write the markdown packet here.")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--today", default=None)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    today = date.today()
    if args.today:
        parsed = datetime.strptime(args.today, "%Y-%m-%d").date()
        today = parsed
    packet = compile_packet(args.dict_root or default_dict_root(), args.log_root or default_log_root(), today)
    if args.out:
        args.out.write_text(str(packet["markdown"]), encoding="utf-8")
    if args.json:
        public = {key: value for key, value in packet.items() if key != "markdown"}
        public["markdown_chars"] = len(str(packet["markdown"]))
        print(json.dumps(public, indent=2))
    else:
        print(packet["markdown"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
