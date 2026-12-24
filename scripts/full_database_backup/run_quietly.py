"""Run one command and keep everything it says out of the public log.

This repository is public, so anyone can read a workflow's log. Database
tools, rclone and Python itself quote stored values, table names and file
names in their errors. Everything the command prints goes into a private log
file, which the workflow stores beside the backup in Google Drive. The public
log gets "passed" or "failed" and where to look.

With --public-stdout the command's own standard output is shown. Only a script
that prints nothing but a result may use it.

Usage: python run_quietly.py --name "Dump" --log FILE [--public-stdout] -- COMMAND...
"""
import argparse
import pathlib
import subprocess
import sys


def run(name, log_path, command, public_stdout=False):
    log_path = pathlib.Path(log_path)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with open(log_path, "ab") as log:
        log.write(f"\n== {name}\n".encode())
        log.flush()
        try:
            code = subprocess.run(command, stdout=None if public_stdout else log, stderr=log).returncode
        except OSError as error:
            log.write(f"{error.__class__.__name__}: {error}\n".encode())
            code = 127
    if code == 0:
        print(f"{name}: passed", flush=True)
    else:
        print(f"{name}: failed. Its full output is in {log_path.name}, beside the backup in Google Drive.", flush=True)
    return code


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", required=True)
    parser.add_argument("--log", required=True)
    parser.add_argument("--public-stdout", action="store_true")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if not command:
        parser.error("no command given")
    sys.exit(run(args.name, args.log, command, args.public_stdout))


if __name__ == "__main__":
    main()
