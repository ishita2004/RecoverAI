"""An extra online copy of every paper in Azure Blob Storage. It is optional: without AZURE_STORAGE_CONNECTION_STRING in the .env file, or when
Azure does not answer, the website works as before, because it always opens papers from its own database.

  python blobs.py check     tries the connection with a small test file. It never prints the key."""

import logging
import os
import re
import sys
from hashlib import sha256
from typing import Any

log = logging.getLogger("recoverai.blobs")
OLD = "papers/"  # the first names had no claim in them: papers/D-2005-89825800e306
_ENDINGS = {"application/pdf": ".pdf", "text/plain": ".txt", "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/tiff": ".tif"}
PAUSE = 60.0  # seconds before Azure is asked again after a problem. Its own library would wait much longer


def _setting() -> str:
    return os.environ.get("AZURE_STORAGE_CONNECTION_STRING", "").strip()


def on() -> bool:
    return bool(_setting())


def container_name() -> str:
    return os.environ.get("AZURE_STORAGE_CONTAINER", "").strip() or "recoverai-documents"


def place(claim_id: str, kind: str, document_id: str, content_type: str) -> str:
    """One folder for each claim: CL-2009/police_report_D-2131.pdf. A claim number is typed by a person, so odd signs are taken out."""
    clean = lambda text: re.sub(r"[^A-Za-z0-9._-]+", "-", text).strip(".-") or "other"  # noqa: E731
    return f"{clean(claim_id)}/{clean(kind)}_{clean(document_id)}{_ENDINGS.get(content_type, '')}"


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

    def send(self, name: str, data: bytes, content_type: str, old: str | None = None) -> str | None:
        """The name of the online copy. None if Azure did not take it: it is tried again later. `old` is the copy with the earlier name. It goes only when the new one is there."""
        mark = sha256(data).hexdigest()
        try:
            from azure.core.exceptions import ResourceExistsError, ResourceNotFoundError
            from azure.storage.blob import ContentSettings
            box, about = self._open(), {"content_settings": ContentSettings(content_type=content_type), "metadata": {"sha256": mark}}
            try:
                box.upload_blob(name, data, overwrite=False, **about)
            except ResourceExistsError:
                if box.get_blob_client(name).get_blob_properties().metadata.get("sha256") != mark:  # another paper has this name, and nothing is overwritten
                    ending = os.path.splitext(name)[1]
                    name = f"{name.removesuffix(ending)}_{mark[:12]}{ending}"
                    box.upload_blob(name, data, overwrite=True, **about)
            if old and old != name:
                try:
                    box.delete_blob(old)
                except ResourceNotFoundError:
                    pass
            self.problem = None
            return name
        except Exception as e:  # a wrong key, no internet, a closed account: never a reason to stop
            self.problem, self._container = type(e).__name__, None
            log.warning("The online copy of a paper could not be saved (%s). It is tried again later.", self.problem)
            return None

    def keep(self, name: str, data: bytes, content_type: str) -> bool:
        """A file that the app makes itself, such as a guide or a settlement: the copy is always the same as ours, so an older one is replaced."""
        mark = sha256(data).hexdigest()
        try:
            from azure.core.exceptions import ResourceNotFoundError
            from azure.storage.blob import ContentSettings
            blob = self._open().get_blob_client(name)
            try:
                same = blob.get_blob_properties().metadata.get("sha256") == mark
            except ResourceNotFoundError:
                same = False
            if not same:
                blob.upload_blob(data, overwrite=True, content_settings=ContentSettings(content_type=content_type), metadata={"sha256": mark})
            self.problem = None
            return True
        except Exception as e:
            self.problem, self._container = type(e).__name__, None
            log.warning("The online copy of a file could not be saved (%s). It is tried again later.", self.problem)
            return False

    def get(self, name: str) -> bytes:
        return self._open().download_blob(name).readall()


def summary(blobs: Blobs | None, sent: int, papers: int, guides: int = 0, all_guides: int = 0) -> tuple[bool, str, str]:
    if blobs is None:
        return True, "Off", "No key is set, so papers are only saved on this computer. Everything works without it."
    if blobs.problem:
        return False, "Not answering", f"Azure did not take the last paper ({blobs.problem}). The website does not need it, and it is tried again."
    return True, "Running", f"{sent} of {papers} papers and {guides} of {all_guides} guides have an online copy in Azure Blob Storage."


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
