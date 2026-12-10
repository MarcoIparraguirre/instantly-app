"""Read-only staging monitor. State travels between hosted runs in workflow artifacts."""
import json
import os
import smtplib
import ssl
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, build_opener

HEALTH = "https://instantly-app-git-staging-mi-parraguirre.vercel.app/api/health"
OUTPUT = Path("monitor-output/state.json")
SIGNALS = {"health": "salud de staging", "jobs": "dispatch e inbox de staging",
           "actions": "consulta de GitHub Actions"}


def gh(*args):
    result = subprocess.run(["gh", *args], check=True, capture_output=True,
                            text=True, timeout=25)
    return result.stdout


def load_previous(repo, run):
    # Use only checkpoints produced on main by this workflow, never PR artifacts.
    runs = json.loads(gh("api", f"repos/{repo}/actions/workflows/staging-monitor.yml/runs"
                         "?branch=main&status=completed&per_page=50"))["workflow_runs"]
    eligible = [r for r in runs if str(r["id"]) != run and r["head_repository"]["full_name"] == repo
                and r["event"] in ("schedule", "workflow_dispatch")]
    for r in eligible:
        if r["conclusion"] == "skipped":
            continue
        artifacts = json.loads(gh("api", f"repos/{repo}/actions/runs/{r['id']}/artifacts"))["artifacts"]
        available = {a["name"] for a in artifacts if not a["expired"]}
        for name in ("staging-monitor-state", "staging-monitor-observed"):
            if name in available:
                gh("run", "download", str(r["id"]), "--repo", repo, "--name", name, "--dir", str(OUTPUT.parent))
                return json.loads(OUTPUT.read_text(encoding="utf-8"))
    if any(r["conclusion"] == "success" for r in eligible):
        raise RuntimeError("No se pudo recuperar el último estado del monitor")
    return {"signals": {"health": "ok", "actions": "ok", "jobs": "disabled"}, "pending": []}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def probe_health():
    code = None
    try:
        with build_opener(NoRedirect).open(HEALTH, timeout=20) as response:
            code = response.status
            data = json.loads(response.read(16384))
            ok = code == 200 and isinstance(data, dict) and data.get("status") == "ok"
            return {"http": code, "status": "ok" if ok else "unexpected_response"}
    except HTTPError as exc:
        return {"http": exc.code, "status": "http_error"}
    except (ValueError, OSError) as exc:
        return {"http": code, "status": type(exc).__name__}


def probe_jobs(repo, previous):
    since = datetime.now(timezone.utc) - timedelta(minutes=30)
    runs = json.loads(gh("run", "list", "--repo", repo, "--workflow", "cron-jobs.yml",
                         "--branch", "staging", "--created", ">=" + since.isoformat(timespec="seconds"),
                         "--json", "databaseId,event", "--limit", "100"))
    setting = os.getenv("REQUIRE_STAGING_JOBS", "").lower()
    scheduled = setting == "true" or (setting != "false" and
                (previous != "disabled" or any(r["event"] == "schedule" for r in runs)))
    if not scheduled:
        return "disabled", None
    for r in runs:
        jobs = json.loads(gh("run", "view", str(r["databaseId"]), "--repo", repo, "--json", "jobs"))["jobs"]
        passed = {j["name"] for j in jobs if j["conclusion"] == "success"}
        if {"staging / dispatch", "staging / unibox-sync"} <= passed:
            return "ok", r["databaseId"]
    return "failed", None


def save(state):
    OUTPUT.parent.mkdir(exist_ok=True)
    temp = OUTPUT.with_suffix(".tmp")
    temp.write_text(json.dumps(state, ensure_ascii=False) + "\n", encoding="utf-8")
    temp.replace(OUTPUT)


def probe():
    repo, run = os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_RUN_ID"]
    previous = load_previous(repo, run)
    samples = [probe_health()]
    if samples[0]["status"] != "ok":
        time.sleep(5)
        samples.append(probe_health())
    signals = dict(previous["signals"])
    signals["health"] = "ok" if samples[-1]["status"] == "ok" else "failed"
    job_run = None
    try:
        signals["jobs"], job_run = probe_jobs(repo, signals["jobs"])
        signals["actions"] = "ok"
    except (subprocess.SubprocessError, OSError, ValueError, KeyError):
        signals["actions"] = "failed"
    observed = {"utc": datetime.now(timezone.utc).isoformat(), "run": run, "samples": samples,
                "signals": signals, "verified_job_run": job_run}
    print(json.dumps(observed), flush=True)
    pending = previous["pending"]
    for key, value in signals.items():
        if (value == "failed") != (previous["signals"][key] == "failed"):
            pending.append({"key": key, "status": value, "run": run, "utc": observed["utc"],
                            "http": samples[-1]["http"]})
    save({**observed, "pending": pending, "receipts": []})


def notify():
    state = json.loads(OUTPUT.read_text(encoding="utf-8"))
    if not state["pending"] and os.getenv("VERIFY_MAIL", "").lower() != "true":
        return
    settings = json.loads(os.environ["MONITOR_SMTP"])
    ctx = ssl.create_default_context()
    port = int(settings["port"])
    if port == 465:
        server = smtplib.SMTP_SSL(settings["host"], port, timeout=20, context=ctx)
    else:
        server = smtplib.SMTP(settings["host"], port, timeout=20)
    with server:
        if port != 465:
            server.starttls(context=ctx)
        server.login(settings["user"], settings["password"])
        print("Autenticación SMTP verificada.")
        while state["pending"]:
            event = state["pending"][0]
            status = "Fallo" if event["status"] == "failed" else "Recuperación"
            ref = f"H38-STG-{event['run']}-{event['key']}"
            repo = os.environ["GITHUB_REPOSITORY"]
            link = f"https://github.com/{repo}/actions/runs/{event['run']}"
            message = EmailMessage()
            message["From"], message["To"] = settings["from"], settings["to"]
            message["Subject"] = f"Sendípides | {status} de {SIGNALS[event['key']]} | {ref}"
            message["Message-ID"] = f"<{ref}@{settings['from'].rsplit('@', 1)[-1]}>"
            message.set_content(f"{message['Subject']}\nHora UTC: {event['utc']}\n"
                                f"Salud HTTP: {event['http']}\n{HEALTH}\nRegistro: {link}")
            server.send_message(message)
            state["receipts"].append(ref)
            state["pending"].pop(0)
            save(state)
            print(f"SMTP aceptó {ref}.")


if __name__ == "__main__":
    try:
        {"probe": probe, "notify": notify}[sys.argv[1]]()
    except Exception as exc:
        # Remote errors can contain email addresses or authentication details.
        sys.exit(f"Falló {sys.argv[1]} ({type(exc).__name__}). Consultar el estado de la ejecución.")
