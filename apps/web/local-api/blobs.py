"""An extra online copy of every paper in Azure Blob Storage. It is optional: without AZURE_STORAGE_CONNECTION_STRING in the .env file, or when
Azure does not answer, the website works as before, because it always opens papers from its own database.

  python blobs.py check     tries the connection with a small test file. It never prints the key."""

import logging
import os
import sys
from hashlib import sha256
from typing import Any

log = logging.getLogger("recoverai.blobs")
PAUSE = 60.0  # seconds before Azure is asked again after a problem. Its own library would wait much longer


def _setting() -> str:
    return os.environ.get("AZURE_STORAGE_CONNECTION_STRING", "").strip()


def on() -> bool:
    return bool(_setting())


def container_name() -> str:
    return os.environ.get("AZURE_STORAGE_CONTAINER", "").strip() or "recoverai-documents"


class Blobs:
    def __init__(self) -> None:
        self.problem: str | None = None
        self._container: Any = None

    def _open(self) -> Any:
        if self._container is None:
            logging.getLogger("azure").setLevel(logging.ERROR)  # its own log lines show addresses
            from azure.core.exceptions import ResourceExistsError
            from azure.storage.blob import BlobServiceClient
            container = BlobServiceClient.from_connection_string(_setting(), connection_timeout=5, read_timeout=30, retry_total=0).get_container_client(container_name())
            try:
                container.create_container()  # private: nobody can open a paper without the key
            except ResourceExistsError:
                pass
            self._container = container
        return self._container

    def send(self, document_id: str, data: bytes, content_type: str) -> str | None:
        """The name of the online copy. None if Azure did not take it: it is tried again later."""
        name = f"papers/{document_id}-{sha256(data).hexdigest()[:12]}"  # another content is another name, so nothing is overwritten
        try:
            from azure.storage.blob import ContentSettings
            self._open().upload_blob(name, data, overwrite=True, content_settings=ContentSettings(content_type=content_type))
            self.problem = None
            return name
        except Exception as e:  # a wrong key, no internet, a closed account: never a reason to stop
            self.problem, self._container = type(e).__name__, None
            log.warning("The online copy of a paper could not be saved (%s). It is tried again later.", self.problem)
            return None

    def get(self, name: str) -> bytes:
        return self._open().download_blob(name).readall()


def summary(blobs: Blobs | None, sent: int, papers: int) -> tuple[bool, str, str]:
    if blobs is None:
        return True, "Off", "No key is set, so papers are only saved on this computer. Everything works without it."
    if blobs.problem:
        return False, "Not answering", f"Azure did not take the last paper ({blobs.problem}). The website does not need it, and it is tried again."
    return True, "Running", f"{sent} of {papers} papers have an online copy in Azure Blob Storage."


def main(args: list[str]) -> int:
    if args != ["check"]:
        print(__doc__)
        return 2
    if not on():
        print("AZURE_STORAGE_CONNECTION_STRING is empty. The website works without it.")
        return 1
    blobs = Blobs()
    name = blobs.send("connection-test", b"RecoverAI test", "text/plain")
    if not name or blobs.get(name) != b"RecoverAI test":
        print(f"It does not work yet ({blobs.problem}). Check the connection string in the .env file.")
        return 1
    blobs._open().delete_blob(name)
    print(f"It works. Papers will be copied to the container {container_name()}.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
