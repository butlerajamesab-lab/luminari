"""What the public log of a backup run may show, proven on a throwaway database.

Each test starts its own Postgres server in a temporary folder, runs the real
scripts the way the workflow does, and removes the server. The values below are
made up. A database setting that pg_dump doesn't carry makes the check on
`people` fail in the restored copy, so the server's error quotes the whole row.

Run: python scripts/full_database_backup/test_public_log.py
Needs: psycopg and the Postgres server programs (initdb, pg_ctl).
"""
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest

import psycopg

here = pathlib.Path(__file__).resolve().parent
workflow = here.parents[1] / ".github/workflows/full_database_backup.yml"
made_up_value = "Made-Up Person 4471 Example Lane"
private_words = [made_up_value, "Made-Up", "people", "helpers", "made_up_role", "violates", "Traceback"]


def server_programs():
    found = sorted(pathlib.Path("/usr/lib/postgresql").glob("*/bin/initdb"), key=lambda path: int(path.parts[-3]))
    if found:
        return found[-1].parent
    on_path = shutil.which("initdb")
    if not on_path:
        raise RuntimeError("Postgres server programs not found")
    return pathlib.Path(on_path).parent


class PublicLog(unittest.TestCase):
    def setUp(self):
        self.folder = pathlib.Path(tempfile.mkdtemp(prefix="backup_log_test_"))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        programs = server_programs()
        # Postgres refuses to run as root, so a root shell hands the server to its own user.
        self.as_server = []
        if os.geteuid() == 0:
            shutil.chown(self.folder, "postgres")
            self.as_server = ["runuser", "-u", "postgres", "--"]
        self.folder.chmod(0o755)
        data = self.folder / "data"
        self.server([programs / "initdb", "-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"])
        self.addCleanup(self.server, [programs / "pg_ctl", "-D", data, "-m", "immediate", "stop"])
        self.server([programs / "pg_ctl", "-D", data, "-w", "-l", self.folder / "server.log", "-o", f"-c listen_addresses='' -k {self.folder}", "start"])
        self.environment = {**os.environ, "PATH": f"{programs}{os.pathsep}{os.environ['PATH']}"}

        self.run_sql("postgres", "create role made_up_role nologin", "create database source", "create database scratch",
                     "alter database source set test.allowed = 'on'")
        self.run_sql(
            "source",
            "create function allowed() returns boolean language sql stable as $$ select coalesce(current_setting('test.allowed', true), '') = 'on' $$",
            "create table people (id integer primary key, name text not null, constraint only_here check (public.allowed()))",
            "create table helpers (id integer primary key)",
            "insert into helpers select generate_series(1, 3)",
        )
        self.backup = self.folder / "backup"
        self.log = self.folder / "logs" / "log.txt"

    def server(self, command):
        subprocess.run([*self.as_server, *map(str, command)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, cwd="/")

    def url(self, database):
        return f"postgresql://postgres@/{database}?host={self.folder}"

    def run_sql(self, database, *statements):
        with psycopg.connect(self.url(database), autocommit=True) as connection:
            for statement in statements:
                connection.execute(statement)

    def run_step(self, name, script, *arguments):
        """The workflow's own command line. Returns the exit code and everything the public log would hold."""
        done = subprocess.run(
            [sys.executable, here / "run_quietly.py", "--name", name, "--log", self.log, "--public-stdout", "--",
             sys.executable, here / script, *map(str, arguments)],
            env={**self.environment, "LUMINARI_BACKUP_DATABASE_URL": self.url("source")},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
        return done.returncode, done.stdout

    def dump(self):
        return self.run_step("Dump", "dump_full_database.py", "--output", self.backup)

    def restore(self, report_name="restore_report_1_1.json"):
        return self.run_step("Restore test", "verify_restore.py", "--backup", self.backup,
                             "--scratch-url", self.url("scratch"), "--report-name", report_name)

    def assert_nothing_private(self, output):
        for word in private_words:
            self.assertNotIn(word, output)

    def test_a_row_that_fails_to_restore_is_not_quoted(self):
        self.run_sql("source", f"insert into people values (1, '{made_up_value}')")
        code, output = self.dump()
        self.assertEqual(code, 0, self.log.read_text())
        self.assert_nothing_private(output)

        code, output = self.restore()
        self.assert_nothing_private(output)
        # The value really was in the server's error, and the private log keeps it.
        self.assertIn(made_up_value, self.log.read_text())
        self.assertIn("Restore test failed. Errors: 2. Full report: restore_report_1_1.json", output)

    def test_a_row_that_fails_to_restore_still_fails_the_run(self):
        self.run_sql("source", f"insert into people values (1, '{made_up_value}')")
        self.assertEqual(self.dump()[0], 0)
        self.assertNotEqual(self.restore()[0], 0)
        report = json.loads((self.backup / "restore_report_1_1.json").read_text())
        self.assertFalse(report["passed"])
        self.assertEqual(report["mismatches"], {"public.people": {"source": 1, "restored": 0}})
        self.assertEqual(report["unexpected_restore_error_count"], 1)

    def test_a_good_restore_passes_and_keeps_an_earlier_report(self):
        self.assertEqual(self.dump()[0], 0)
        (self.backup / "restore_report.json").write_text("earlier")
        code, output = self.restore()
        self.assertEqual(code, 0, self.log.read_text())
        self.assertIn("Restore test passed. Errors: 0.", output)
        self.assert_nothing_private(output)
        self.assertEqual((self.backup / "restore_report.json").read_text(), "earlier")
        self.assertTrue(json.loads((self.backup / "restore_report_1_1.json").read_text())["passed"])

    def test_a_dump_that_stops_says_nothing_private(self):
        self.environment["PATH"] = f"{self.folder}{os.pathsep}/usr/bin:/bin"
        broken = self.folder / "pg_dump"
        broken.write_text(f"#!/bin/sh\necho 'pg_dump: error: {made_up_value}' >&2\nexit 1\n")
        broken.chmod(0o755)
        code, output = self.dump()
        self.assertNotEqual(code, 0)
        self.assert_nothing_private(output)
        self.assertNotIn("postgresql://", output + self.log.read_text())
        self.assertIn(made_up_value, self.log.read_text())

    def test_a_crash_keeps_its_traceback_private(self):
        code, output = self.restore()  # no backup folder, so the script stops on its own
        self.assertNotEqual(code, 0)
        self.assert_nothing_private(output)
        self.assertIn("Traceback", self.log.read_text())


class Workflow(unittest.TestCase):
    def test_nothing_is_uploaded_to_github(self):
        self.assertNotIn("upload-artifact", workflow.read_text())

    def test_the_scripts_and_the_drive_copies_run_quietly(self):
        lines = re.sub(r"\\\n\s*", " ", workflow.read_text()).splitlines()
        steps = [line for line in lines if re.search(r"rclone (copy|check|copyto) |dump_full_database\.py|verify_restore\.py", line) and not line.lstrip().startswith("#")]
        self.assertGreaterEqual(len(steps), 7)
        for step in steps:
            self.assertRegex(step, r"run_quietly\.py|quietly --name|>/dev/null 2>&1")

    def test_a_report_that_cannot_be_stored_fails_the_run(self):
        """Runs both storing steps as GitHub does, with a stand-in for rclone."""
        steps = re.findall(r"- name: Store the .*?\n\s+run: \|\n(.*?)(?=\n +- name:|\n\n)", workflow.read_text(), re.S)
        self.assertEqual(len(steps), 2)
        for script in steps:
            script = textwrap.dedent(re.sub(r"\$\{\{.*?\}\}", "stamp", script))
            for uploads_work in (True, False):
                with self.subTest(script=script, uploads_work=uploads_work), tempfile.TemporaryDirectory() as folder:
                    folder = pathlib.Path(folder)
                    (folder / "backup").mkdir()
                    files = ["backup/restore_report_7.json", "restore_log_7.txt", "dump_log_7.txt"]
                    for name in files:
                        (folder / name).write_text(made_up_value)
                    rclone = folder / "rclone"
                    rclone.write_text(f'#!/bin/sh\necho "$2" >> "{folder}/tried"\nexit {0 if uploads_work else 1}\n')
                    rclone.chmod(0o755)
                    done = subprocess.run(
                        ["bash", "-e", "-c", script], capture_output=True, text=True,
                        env={"PATH": f"{folder}:{os.environ['PATH']}", "RUNNER_TEMP": str(folder), "run_name": "7", "stamp": "stamp", "drive_remote": "drive", "drive_folder": "backups"},
                    )
                    self.assertEqual(done.returncode == 0, uploads_work, done.stdout + done.stderr)
                    self.assertEqual(len((folder / "tried").read_text().splitlines()), script.count('"$RUNNER_TEMP/'))
                    self.assertNotIn(made_up_value, done.stdout + done.stderr)

    def test_the_scratch_database_is_always_removed(self):
        self.assertRegex(workflow.read_text(), r"if: always\(\)\n\s+run: \|\n\s+docker rm --force --volumes scratch")


if __name__ == "__main__":
    unittest.main(verbosity=2)
