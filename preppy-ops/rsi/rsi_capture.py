#!/usr/bin/env python3
"""Append scrubbed RSI lessons, metrics, and Joe draft edits. Pure Python 3 stdlib."""

from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path


BUSINESS_PHONES = ("305-414-0305", "305.414.0305")
BUSINESS_TOKEN = "\u0000BUSINESS_PHONE\u0000"

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(
    r"(?<!\w)(?:\+\d{1,3}[\s.\-]?)?(?:\(\d{3}\)|\d{3})[\s.\-]?\d{3}[\s.\-]?\d{4}(?!\d)"
)
UNIT_RE = re.compile(
    r"(?i)\b(?:unit|apt|apartment|suite|ste)\s*#?\s*[A-Za-z0-9]{1,8}\b|#\d{2,5}[A-Za-z]?\b"
)
SECRET_RES = (
    re.compile(r"\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\b"),
    re.compile(r"\bsk_(?:live|test)_[A-Za-z0-9]+\b"),
    re.compile(r"\bya29\.[A-Za-z0-9._\-]+\b"),
    re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._\-]+=*"),
    re.compile(r"(?i)\b(?:api[_-]?key|password|secret|token|service_role)\b\s*[:=]\s*\S+"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
)
SIGNOFF_RE = re.compile(r"(?i)^(thanks|thank you|best|sincerely|regards|cheers|warmly|talk soon)\b")


def default_log_root() -> Path:
    return Path(__file__).resolve().parent


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value)


def redact_text(text: str) -> str:
    """Remove emails, secrets, unit numbers, and phones other than 305-414-0305."""
    protected = text
    for phone in BUSINESS_PHONES:
        protected = protected.replace(phone, BUSINESS_TOKEN)
    for pattern in SECRET_RES:
        protected = pattern.sub("[secret]", protected)
    protected = EMAIL_RE.sub("[email]", protected)

    def phone_sub(match: re.Match[str]) -> str:
        digits = _digits(match.group(0))
        tail = digits[-10:] if len(digits) >= 10 else digits
        if tail == "3054140305":
            return BUSINESS_TOKEN
        return "[phone]"

    protected = PHONE_RE.sub(phone_sub, protected)
    protected = UNIT_RE.sub("[unit]", protected)
    return protected.replace(BUSINESS_TOKEN, "305-414-0305")


def has_banned_dash(text: str) -> bool:
    return "\u2014" in text or "\u2013" in text or "--" in text


def has_signoff(text: str) -> bool:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines:
        return False
    return SIGNOFF_RE.match(lines[-1]) is not None


def signoff_flag(before: str, after: str) -> str:
    before_flag = has_signoff(before)
    after_flag = has_signoff(after)
    if after_flag and not before_flag:
        return "added"
    if before_flag and not after_flag:
        return "removed"
    return "unchanged"


def edit_stats(before: str, after: str) -> dict[str, int]:
    matcher = difflib.SequenceMatcher(a=before, b=after)
    added = 0
    removed = 0
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag in ("delete", "replace"):
            removed += i2 - i1
        if tag in ("insert", "replace"):
            added += j2 - j1
    return {"chars_added": added, "chars_removed": removed, "chars_changed": added + removed}


def unified_snippet(before: str, after: str, limit: int = 800) -> str:
    diff = difflib.unified_diff(before.splitlines(), after.splitlines(), lineterm="", n=2)
    kept = [line for line in diff if not line.startswith("---") and not line.startswith("+++")]
    return redact_text("\n".join(kept))[:limit]


def append_jsonl(root: Path, name: str, record: dict[str, object]) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    path = root / name
    with path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, ensure_ascii=True, sort_keys=True) + "\n")
    return path


def capture_lesson(
    root: Path,
    *,
    lesson_id: str,
    agent: str,
    domain: str,
    lesson_type: str,
    trigger: str,
    rule: str,
    status: str = "candidate",
    evidence_ref: str | None = None,
    captured_at: str | None = None,
) -> dict[str, object]:
    if lesson_type not in ("failure", "win"):
        raise ValueError("lesson type must be failure or win")
    record: dict[str, object] = {
        "id": redact_text(lesson_id),
        "agent": agent,
        "domain": domain,
        "type": lesson_type,
        "trigger": redact_text(trigger),
        "rule": redact_text(rule),
        "evidence_ref": redact_text(evidence_ref) if evidence_ref else None,
        "status": status,
        "verified_at": None,
        "captured_at": captured_at or utc_now(),
    }
    append_jsonl(root, "lessons.jsonl", record)
    return record


def capture_metric(
    root: Path,
    *,
    agent: str,
    task_type: str,
    outcome: str,
    tokens: int | None = None,
    calls: int = 1,
    duration_ms: int | None = None,
    first_pass: bool | None = None,
    captured_at: str | None = None,
) -> dict[str, object]:
    record: dict[str, object] = {
        "kind": "execution",
        "agent": agent,
        "task_type": redact_text(task_type),
        "outcome": outcome,
        "tokens": tokens,
        "calls": calls,
        "duration_ms": duration_ms,
        "first_pass": first_pass,
        "captured_at": captured_at or utc_now(),
    }
    append_jsonl(root, "metrics.jsonl", record)
    return record


def capture_approval(
    root: Path,
    *,
    first_pass: bool,
    outbox_id: str | None = None,
    captured_at: str | None = None,
) -> dict[str, object]:
    record: dict[str, object] = {
        "kind": "approval",
        "first_pass": first_pass,
        "outbox_id": outbox_id,
        "outcome": "approved",
        "captured_at": captured_at or utc_now(),
    }
    append_jsonl(root, "metrics.jsonl", record)
    return record


def capture_preflight(
    root: Path,
    *,
    reason_code: str,
    source: str,
    blocked: bool = True,
    outbox_id: str | None = None,
    captured_at: str | None = None,
) -> dict[str, object]:
    record: dict[str, object] = {
        "kind": "preflight",
        "reason_code": redact_text(reason_code),
        "source": source,
        "blocked": blocked,
        "outbox_id": outbox_id,
        "captured_at": captured_at or utc_now(),
    }
    append_jsonl(root, "metrics.jsonl", record)
    return record


def capture_draft_edit(
    root: Path,
    *,
    before: str,
    after: str,
    template: str,
    outbox_id: str | None = None,
    captured_at: str | None = None,
) -> dict[str, object]:
    stats = edit_stats(before, after)
    record: dict[str, object] = {
        "template": redact_text(template),
        "outbox_id": outbox_id,
        "chars_changed": stats["chars_changed"],
        "chars_added": stats["chars_added"],
        "chars_removed": stats["chars_removed"],
        "dash_flag": has_banned_dash(after),
        "signoff_flag": signoff_flag(before, after),
        "diff": unified_snippet(before, after),
        "captured_at": captured_at or utc_now(),
    }
    append_jsonl(root, "draft-edits.jsonl", record)
    return record


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rsi_capture",
        description="Append scrubbed RSI lessons, execution metrics, pre-flight codes, and draft edits to JSONL.",
    )
    parser.add_argument("--root", type=Path, default=None, help="Directory for lessons.jsonl, metrics.jsonl, and draft-edits.jsonl.")
    sub = parser.add_subparsers(dest="command", required=True)

    lesson = sub.add_parser("lesson", help="Record a failure or a win.")
    lesson.add_argument("--id", required=True)
    lesson.add_argument("--agent", required=True)
    lesson.add_argument("--domain", required=True)
    lesson.add_argument("--type", required=True, choices=("failure", "win"))
    lesson.add_argument("--trigger", required=True)
    lesson.add_argument("--rule", required=True)
    lesson.add_argument("--status", default="candidate")
    lesson.add_argument("--evidence-ref", default=None)

    metric = sub.add_parser("metric", help="Record an execution metric.")
    metric.add_argument("--agent", required=True)
    metric.add_argument("--task-type", required=True)
    metric.add_argument("--outcome", required=True)
    metric.add_argument("--tokens", type=int, default=None)
    metric.add_argument("--calls", type=int, default=1)
    metric.add_argument("--duration-ms", type=int, default=None)
    metric.add_argument("--first-pass", action="store_true")

    approval = sub.add_parser("approval", help="Record an approval outcome.")
    approval.add_argument("--first-pass", action="store_true")
    approval.add_argument("--outbox-id", default=None)

    preflight = sub.add_parser("preflight", help="Record a pre-flight or guard reason code.")
    preflight.add_argument("--code", required=True)
    preflight.add_argument("--source", required=True)
    preflight.add_argument("--outbox-id", default=None)
    preflight.add_argument("--allowed", action="store_true", help="Mark the check as not blocked.")

    edit = sub.add_parser("draft-edit", help="Record a scrubbed before and after diff.")
    edit.add_argument("--before", required=True)
    edit.add_argument("--after", required=True)
    edit.add_argument("--template", required=True)
    edit.add_argument("--outbox-id", default=None)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    root = args.root or default_log_root()
    if args.command == "lesson":
        record = capture_lesson(
            root,
            lesson_id=args.id,
            agent=args.agent,
            domain=args.domain,
            lesson_type=args.type,
            trigger=args.trigger,
            rule=args.rule,
            status=args.status,
            evidence_ref=args.evidence_ref,
        )
    elif args.command == "metric":
        record = capture_metric(
            root,
            agent=args.agent,
            task_type=args.task_type,
            outcome=args.outcome,
            tokens=args.tokens,
            calls=args.calls,
            duration_ms=args.duration_ms,
            first_pass=True if args.first_pass else None,
        )
    elif args.command == "approval":
        record = capture_approval(root, first_pass=bool(args.first_pass), outbox_id=args.outbox_id)
    elif args.command == "preflight":
        record = capture_preflight(
            root,
            reason_code=args.code,
            source=args.source,
            blocked=not args.allowed,
            outbox_id=args.outbox_id,
        )
    elif args.command == "draft-edit":
        record = capture_draft_edit(
            root,
            before=args.before,
            after=args.after,
            template=args.template,
            outbox_id=args.outbox_id,
        )
    else:
        parser.print_help()
        return 2
    print(json.dumps({"ok": True, "command": args.command, "id": record.get("id") or record.get("kind") or record.get("template")}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
