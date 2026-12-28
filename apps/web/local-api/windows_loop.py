"""Only for Windows. Python's usual loop stops listening for good when one new connection breaks at a bad moment (WinError 64):
the program runs on, but nobody can reach it. Here a small thread takes the new connections and ignores a broken one.
In Docker the API runs on Linux and does not need it."""

import asyncio
import threading
import time
from typing import Any


class SteadyLoop(asyncio.ProactorEventLoop):
    def _start_serving(self, protocol_factory: Any, sock: Any, sslcontext: Any = None, server: Any = None, *_: Any, **__: Any) -> None:
        if sslcontext:
            raise NotImplementedError("The local API does not use https.")
        sock.setblocking(True)

        def take(conn: Any, address: Any) -> None:
            try:
                self._make_socket_transport(conn, protocol_factory(), extra={"peername": address}, server=server)
            except OSError:  # it broke before we could answer
                conn.close()

        def listen() -> None:
            while sock.fileno() != -1:
                try:
                    conn, address = sock.accept()
                    conn.setblocking(False)
                except OSError:  # a broken connection, or the program stops and closed `sock`
                    time.sleep(0.001)
                    continue
                try:
                    self.call_soon_threadsafe(take, conn, address)
                except RuntimeError:  # the loop is closed
                    conn.close()
                    return

        threading.Thread(target=listen, name="new connections", daemon=True).start()
