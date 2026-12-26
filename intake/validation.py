"""Only the project's typed compiler produces Lean. Run it outside the web request."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

import rule_drafts
from rule_interactions import RULES, interaction_code
from . import ROOT


def canonical(draft):
    # Fact order determines the generated Lean argument order.
    return json.dumps(draft, indent=2, allow_nan=False, ensure_ascii=False) + "\n"


def lean(source):
    with tempfile.TemporaryDirectory(prefix="intake-") as folder:
        path = Path(folder) / "Check.lean"
        code = source if source.startswith("import Std\n") else "import Std\n" + source
        path.write_text(code, encoding="utf-8")
        # No GitHub or intake credentials in the prover's environment.
        env = {k: os.environ[k] for k in ("PATH", "HOME", "ELAN_HOME", "ELAN_TOOLCHAIN",
                                         "LANG", "LC_ALL") if k in os.environ}
        result = subprocess.run(["lean", "-DwarningAsError=true", "-j1", str(path)],
                                cwd=ROOT, env=env, timeout=45, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if not result.returncode:
            return []
        # Map Lean's generated line numbers to contributor fields, never return logs.
        lines = code.splitlines()
        errors = []
        for n in re.findall(rb"Check\.lean:(\d+):\d+: error", result.stdout):
            i = int(n) - 1
            if 0 <= i < len(lines) and lines[i].startswith("example "):
                num = sum(x.startswith("example ") for x in lines[:i+1])
                errors.append(f"Example {num} disagrees with the condition. Check the inputs and expected outcome.")
        if not errors and b"Check.lean:" not in result.stdout:
            raise RuntimeError("Lean could not run")
        return errors or ["Lean could not prove that 'when' implies 'requires'. Check limits and counterexamples."]


def check(queue, drafts, runner=lean, *, artifacts=None):
    problems = {}
    for key, record in drafts.items():
        try:
            code = rule_drafts.compile_rule(key, queue[key], record)
        except (ValueError, SyntaxError, RecursionError, OverflowError) as exc:
            problems[key] = [str(exc)[:600]]
            continue
        try:
            messages = runner(code)
        except subprocess.TimeoutExpired:
            messages = ["Lean timed out. Simplify this section or ask a maintainer to check it."]
        if messages:
            problems[key] = messages
        elif artifacts is not None:
            artifacts[key] = "import Std\n" + code
    if not problems and set(drafts).intersection(k for k, _ in RULES.values()):
        with tempfile.TemporaryDirectory(prefix="intake-links-") as temp:
            for key, _ in RULES.values():
                path = Path(temp) / (key + ".json")
                if key in drafts:
                    path.write_text(canonical(drafts[key]), encoding="utf-8")
                else:
                    path.write_bytes((ROOT / "contributions/drafts" / path.name).read_bytes())
            if runner(interaction_code(queue, Path(temp))):
                problems["batch"] = ["The linked rules disagree. Check the shared facts and exceptions."]
    return problems
