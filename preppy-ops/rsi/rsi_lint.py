#!/usr/bin/env python3
"""Lint per-app living dictionaries. Pure Python 3 stdlib. Zero tokens."""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path


LINE_CAP = 120
FACT_STALE_DAYS = 90
ENTRY_KINDS = ("RULE", "QUIRK", "FACT", "TEMPLATE")


@dataclass
class Entry:
    kind: str
    entry_id: str
    path: str
    line: int
    hits: int | None = None
    added: str | None = None
    verified: str | None = None
    source: str | None = None
    test_id: str | None = None
    metric: str | None = None
    file_ref: str | None = None
    body: list[str] = field(default_factory=list)


@dataclass
class Issue:
    severity: str
    path: str
    line: int
    message: str
    entry_id: str | None = None

    def as_dict(self) -> dict[str, object]:
        payload: dict[str, object] = {
            "severity": self.severity,
            "path": self.path,
            "line": self.line,
            "message": self.message,
        }
        if self.entry_id:
            payload["id"] = self.entry_id
        return payload


@dataclass
class LintReport:
    files: list[dict[str, object]]
    entries: list[Entry]
    violations: list[Issue]
    warnings: list[Issue]

    @property
    def ok(self) -> bool:
        return not self.violations


def default_dict_root() -> Path:
    return Path(__file__).resolve().parent.parent / "dictionaries"


def parse_date(value: str) -> date | None:
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        return None


def entry_kind(line: str) -> str | None:
    token = line.split(" ", 1)[0] if line else ""
    if token in ENTRY_KINDS:
        return token
    return None


def split_header(line: str) -> list[str]:
    return [part.strip() for part in line.split("|")]


def parse_rule(header: str, line_no: int, rel: str, body: list[str], issues: list[Issue]) -> Entry | None:
    parts = split_header(header)
    entry = Entry(kind="RULE", entry_id="", path=rel, line=line_no, body=body)
    if len(parts) != 4 or not parts[0].startswith("RULE "):
        issues.append(Issue("violation", rel, line_no, "RULE header must be 'RULE <id> | hits <N> | added YYYY-MM-DD | test <test-id>'"))
        return None
    entry.entry_id = parts[0][len("RULE ") :].strip()
    hits_token = parts[1]
    added_token = parts[2]
    test_token = parts[3]
    if not entry.entry_id or any(ch.isspace() for ch in entry.entry_id):
        issues.append(Issue("violation", rel, line_no, "RULE id is missing", entry.entry_id or None))
    if not hits_token.lower().startswith("hits "):
        issues.append(Issue("violation", rel, line_no, "RULE hits field is missing", entry.entry_id))
    else:
        raw_hits = hits_token[len("hits ") :].strip()
        if not raw_hits.isdigit():
            issues.append(Issue("violation", rel, line_no, "RULE hits must be an integer", entry.entry_id))
        else:
            entry.hits = int(raw_hits)
    if not added_token.lower().startswith("added "):
        issues.append(Issue("violation", rel, line_no, "RULE added date is missing", entry.entry_id))
    else:
        entry.added = added_token[len("added ") :].strip()
        if parse_date(entry.added) is None:
            issues.append(Issue("violation", rel, line_no, "RULE added date must be YYYY-MM-DD", entry.entry_id))
    if not test_token.lower().startswith("test "):
        issues.append(Issue("violation", rel, line_no, "RULE requires test <id>", entry.entry_id))
    else:
        entry.test_id = test_token[len("test ") :].strip()
        if not entry.test_id:
            issues.append(Issue("violation", rel, line_no, "RULE requires test <id>", entry.entry_id))
    if len(body) > 2:
        issues.append(Issue("violation", rel, line_no, "RULE body must be at most 2 lines", entry.entry_id))
    if not body:
        issues.append(Issue("violation", rel, line_no, "RULE body is required", entry.entry_id))
    joined = " ".join(body).lower()
    if "must" not in joined and "never" not in joined:
        issues.append(Issue("violation", rel, line_no, "RULE body must say must or never", entry.entry_id))
    return entry


def parse_quirk(header: str, line_no: int, rel: str, body: list[str], issues: list[Issue]) -> Entry | None:
    parts = split_header(header)
    if len(parts) != 3 or not parts[0].startswith("QUIRK "):
        issues.append(Issue("violation", rel, line_no, "QUIRK header must be 'QUIRK <id> | hits <N> | added YYYY-MM-DD'"))
        return None
    entry = Entry(kind="QUIRK", entry_id=parts[0][len("QUIRK ") :].strip(), path=rel, line=line_no, body=body)
    hits_token = parts[1]
    added_token = parts[2]
    if hits_token.lower().startswith("hits "):
        raw_hits = hits_token[len("hits ") :].strip()
        if raw_hits.isdigit():
            entry.hits = int(raw_hits)
        else:
            issues.append(Issue("violation", rel, line_no, "QUIRK hits must be an integer", entry.entry_id))
    else:
        issues.append(Issue("violation", rel, line_no, "QUIRK hits field is missing", entry.entry_id))
    if added_token.lower().startswith("added "):
        entry.added = added_token[len("added ") :].strip()
        if parse_date(entry.added) is None:
            issues.append(Issue("violation", rel, line_no, "QUIRK added date must be YYYY-MM-DD", entry.entry_id))
    else:
        issues.append(Issue("violation", rel, line_no, "QUIRK added date is missing", entry.entry_id))
    symptom = " ".join(body).lower()
    if "symptom" not in symptom or "fix" not in symptom:
        issues.append(Issue("violation", rel, line_no, "QUIRK needs a symptom and a fix", entry.entry_id))
    return entry


def parse_fact(header: str, line_no: int, rel: str, body: list[str], today: date, issues: list[Issue], warnings: list[Issue]) -> Entry | None:
    parts = split_header(header)
    if len(parts) != 3 or not parts[0].startswith("FACT "):
        issues.append(Issue("violation", rel, line_no, "FACT header must be 'FACT <id> | verified YYYY-MM-DD | source <url-or-ref>'"))
        return None
    entry = Entry(kind="FACT", entry_id=parts[0][len("FACT ") :].strip(), path=rel, line=line_no, body=body)
    verified_token = parts[1]
    source_token = parts[2]
    if not verified_token.lower().startswith("verified "):
        issues.append(Issue("violation", rel, line_no, "FACT requires verified YYYY-MM-DD", entry.entry_id))
    else:
        entry.verified = verified_token[len("verified ") :].strip()
        verified_on = parse_date(entry.verified)
        if verified_on is None:
            issues.append(Issue("violation", rel, line_no, "FACT verified date must be YYYY-MM-DD", entry.entry_id))
        elif (today - verified_on).days > FACT_STALE_DAYS:
            warnings.append(Issue("warning", rel, line_no, "FACT is older than 90 days and needs re-verification", entry.entry_id))
    if not source_token.lower().startswith("source "):
        issues.append(Issue("violation", rel, line_no, "FACT requires source <url-or-ref>", entry.entry_id))
    else:
        entry.source = source_token[len("source ") :].strip()
        if not entry.source:
            issues.append(Issue("violation", rel, line_no, "FACT requires source <url-or-ref>", entry.entry_id))
    return entry


def parse_template(header: str, line_no: int, rel: str, body: list[str], issues: list[Issue]) -> Entry | None:
    parts = split_header(header)
    if len(parts) != 3 or not parts[0].startswith("TEMPLATE "):
        issues.append(Issue("violation", rel, line_no, "TEMPLATE header must be 'TEMPLATE <id> | <metric> | file <path>'"))
        return None
    entry = Entry(kind="TEMPLATE", entry_id=parts[0][len("TEMPLATE ") :].strip(), path=rel, line=line_no, body=body)
    entry.metric = parts[1].strip()
    file_token = parts[2]
    if not entry.metric:
        issues.append(Issue("violation", rel, line_no, "TEMPLATE metric is missing", entry.entry_id))
    if not file_token.lower().startswith("file "):
        issues.append(Issue("violation", rel, line_no, "TEMPLATE requires file <path>", entry.entry_id))
    else:
        entry.file_ref = file_token[len("file ") :].strip()
        if not entry.file_ref:
            issues.append(Issue("violation", rel, line_no, "TEMPLATE requires file <path>", entry.entry_id))
    if len(body) > 2:
        issues.append(Issue("violation", rel, line_no, "TEMPLATE is a pointer only and must stay within 2 lines", entry.entry_id))
    return entry


def scan_file(path: Path, root: Path, today: date) -> tuple[dict[str, object], list[Entry], list[Issue], list[Issue]]:
    rel = str(path.relative_to(root))
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    violations: list[Issue] = []
    warnings: list[Issue] = []
    if len(lines) > LINE_CAP:
        violations.append(Issue("violation", rel, 1, f"dictionary is {len(lines)} lines and the cap is {LINE_CAP}"))
    entries: list[Entry] = []
    index = 0
    while index < len(lines):
        kind = entry_kind(lines[index].strip())
        if not kind:
            index += 1
            continue
        header = lines[index].strip()
        body: list[str] = []
        cursor = index + 1
        while cursor < len(lines) and lines[cursor].strip() and entry_kind(lines[cursor].strip()) is None:
            body.append(lines[cursor].strip())
            cursor += 1
        line_no = index + 1
        parsed: Entry | None
        if kind == "RULE":
            parsed = parse_rule(header, line_no, rel, body, violations)
        elif kind == "QUIRK":
            parsed = parse_quirk(header, line_no, rel, body, violations)
        elif kind == "FACT":
            parsed = parse_fact(header, line_no, rel, body, today, violations, warnings)
        else:
            parsed = parse_template(header, line_no, rel, body, violations)
        if parsed and parsed.entry_id:
            entries.append(parsed)
        index = cursor
    summary = {
        "path": rel,
        "lines": len(lines),
        "entries": len(entries),
    }
    return summary, entries, violations, warnings


def lint_tree(root: Path, today: date | None = None) -> LintReport:
    today = today or date.today()
    violations: list[Issue] = []
    warnings: list[Issue] = []
    files: list[dict[str, object]] = []
    entries: list[Entry] = []
    if not root.is_dir():
        violations.append(Issue("violation", str(root), 1, "dictionary root is missing"))
        return LintReport(files, entries, violations, warnings)
    paths = sorted(path for path in root.rglob("*.md") if path.is_file())
    seen: dict[str, str] = {}
    for path in paths:
        summary, found, file_violations, file_warnings = scan_file(path, root, today)
        files.append(summary)
        entries.extend(found)
        violations.extend(file_violations)
        warnings.extend(file_warnings)
    for entry in entries:
        previous = seen.get(entry.entry_id)
        if previous:
            violations.append(
                Issue(
                    "violation",
                    entry.path,
                    entry.line,
                    f"duplicate id {entry.entry_id} also appears in {previous}",
                    entry.entry_id,
                )
            )
        else:
            seen[entry.entry_id] = entry.path
    return LintReport(files, entries, violations, warnings)


def report_payload(report: LintReport) -> dict[str, object]:
    return {
        "ok": report.ok,
        "files": len(report.files),
        "entries": len(report.entries),
        "line_cap": LINE_CAP,
        "file_summaries": report.files,
        "violations": [issue.as_dict() for issue in report.violations],
        "warnings": [issue.as_dict() for issue in report.warnings],
    }


def build_skill_index(root: Path, today: date | None = None) -> dict[str, object]:
    report = lint_tree(root, today)
    dictionaries = []
    for summary in report.files:
        rel = str(summary["path"])
        parts = Path(rel).parts
        agent = parts[0] if parts else ""
        app = Path(rel).stem
        dictionaries.append(
            {
                "agent": agent,
                "app": app,
                "path": f"preppy-ops/dictionaries/{rel}",
                "lines": summary["lines"],
                "entries": summary["entries"],
            }
        )
    return {
        "version": "1.0.0",
        "updated": (today or date.today()).isoformat(),
        "line_cap": LINE_CAP,
        "dictionaries": dictionaries,
    }


def render_text(report: LintReport) -> str:
    if report.ok:
        lines = [
            f"PASS {len(report.files)} dictionaries, {len(report.entries)} entries, {len(report.warnings)} warnings",
        ]
    else:
        lines = [f"FAIL {len(report.violations)} violations"]
        for issue in report.violations:
            lines.append(f"{issue.path}:{issue.line}: {issue.message}")
    for issue in report.warnings:
        lines.append(f"WARN {issue.path}:{issue.line}: {issue.message}")
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rsi_lint",
        description="Lint Preppy living dictionaries. Enforces the 120 line cap, RULE tests, FACT sources, and unique ids.",
    )
    parser.add_argument("--root", type=Path, default=None, help="Dictionary root. Defaults to preppy-ops/dictionaries.")
    parser.add_argument("--json", action="store_true", help="Print a JSON report.")
    parser.add_argument("--today", default=None, help="Override today's date as YYYY-MM-DD. Used for the 90 day FACT warning.")
    parser.add_argument("--skill-index", type=Path, default=None, help="Write skill-index.json to this path.")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    today = date.today()
    if args.today:
        parsed = parse_date(args.today)
        if parsed is None:
            print("today must be YYYY-MM-DD", file=sys.stderr)
            return 1
        today = parsed
    root = args.root or default_dict_root()
    report = lint_tree(root, today)
    if args.skill_index:
        payload = build_skill_index(root, today)
        args.skill_index.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    if args.json:
        print(json.dumps(report_payload(report), indent=2))
    else:
        print(render_text(report))
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())
