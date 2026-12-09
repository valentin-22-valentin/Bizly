"""python -m raza [client]  - starts the program of a client in clienti/ and opens it in the browser."""

import argparse
import asyncio
import logging
import socket
import threading
import webbrowser

from aiohttp import web

from . import client
from .db import DatabaseDown
from .server import make_app

parser = argparse.ArgumentParser(prog="raza")
parser.add_argument("client", nargs="?", default="demo")
parser.add_argument("--port", type=int)
parser.add_argument("--no-browser", action="store_true")
args = parser.parse_args()
whose = client.load(args.client)
port = args.port or whose.port

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
logging.getLogger("aiohttp.access").setLevel(logging.WARNING)
url = f"http://localhost:{port}"

# Checked first: opening the database marks running searches as interrupted, which must not
# happen to a copy of the program that is already running.
with socket.socket() as probe:
    if probe.connect_ex(("127.0.0.1", port)) == 0:
        print(f"  Something is already running on port {port}, most likely the program itself: {url}")
        if not args.no_browser:
            webbrowser.open(url)
        raise SystemExit(1)
try:
    app = make_app(whose)
except DatabaseDown as exc:
    print(f"\n  Cannot reach the database. Is SQL Server running, and does it have the database?\n  {exc}\n")
    raise SystemExit(1)
if not args.no_browser:
    threading.Timer(1.2, webbrowser.open, [url]).start()
print(f"\n  Bizly is running: {url}\n  To stop it: Ctrl+C, or close this window.\n")
web.run_app(app, host="127.0.0.1", port=port, print=None, loop=asyncio.new_event_loop())
