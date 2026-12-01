"""Manage only the process trees started by this launcher."""

import os
import signal
import subprocess

import psutil


def launch(*args, **kwargs):
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    return subprocess.Popen(*args, **kwargs)


def stop(process):
    if process.poll() is not None:
        return
    try:
        root = psutil.Process(process.pid)
        owned = [*reversed(root.children(recursive=True)), root]
        if os.name == "nt":
            try:
                process.send_signal(signal.CTRL_BREAK_EVENT)
            except OSError:
                root.terminate()
        else:
            os.killpg(process.pid, signal.SIGTERM)
    except (ProcessLookupError, psutil.NoSuchProcess):
        process.wait()
        return
    _, alive = psutil.wait_procs(owned, timeout=8)
    for child in alive:
        try:
            child.kill()
        except psutil.NoSuchProcess:
            pass
    psutil.wait_procs(alive, timeout=5)
    process.wait()
