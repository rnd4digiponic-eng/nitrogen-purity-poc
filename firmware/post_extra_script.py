from os import makedirs
from os.path import exists, getsize, join
import hashlib
import json
import re
import shutil

Import("env")

PROJECT_DIR = env["PROJECT_DIR"]
ARTIFACT_DIR = join(PROJECT_DIR, "artifacts", "firmware")
VERSION_HEADER = join(PROJECT_DIR, "include", "app_version.h")
FLASH_SIZE_BYTES = 0x400000
OTA_SLOT_SIZE_BYTES = 0x1D0000
OTA_SLOT_WARNING_BYTES = int(OTA_SLOT_SIZE_BYTES * 0.90)


def get_firmware_version():
    if not exists(VERSION_HEADER):
        raise RuntimeError(f"Version header tidak ditemukan: {VERSION_HEADER}")
    with open(VERSION_HEADER, "r", encoding="utf-8") as file:
        for line in file:
            match = re.search(r'^\s*#define\s+FIRMWARE_VERSION\s+"([^"]+)"', line)
            if match:
                version = match.group(1).strip()
                if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?", version):
                    raise RuntimeError(f"Format FIRMWARE_VERSION tidak valid: {version}")
                return version
    raise RuntimeError("FIRMWARE_VERSION tidak ditemukan pada app_version.h")


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as file:
        for chunk in iter(lambda: file.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def copy_firmware_bin(target, source, env):
    del source
    source_bin = target[0].get_abspath()
    version = get_firmware_version()
    pio_environment = env["PIOENV"]
    name = f"nitropurity_esp_{version}_{pio_environment}.bin"
    destination = join(ARTIFACT_DIR, name)
    if not exists(source_bin):
        raise RuntimeError(f"Source firmware tidak ditemukan: {source_bin}")
    size = getsize(source_bin)
    if size > OTA_SLOT_SIZE_BYTES:
        raise RuntimeError(f"Firmware {size} byte melebihi OTA slot {OTA_SLOT_SIZE_BYTES} byte")
    if size > OTA_SLOT_WARNING_BYTES:
        print(f"WARNING: firmware memakai {size}/{OTA_SLOT_SIZE_BYTES} byte (>90%)")
    makedirs(ARTIFACT_DIR, exist_ok=True)
    shutil.copy2(source_bin, destination)
    digest = sha256_file(destination)
    with open(destination + ".sha256", "w", encoding="utf-8", newline="\n") as file:
        file.write(f"{digest}  {name}\n")
    manifest = {
        "project": "nitropurity", "environment": pio_environment,
        "version": version, "filename": name, "size_bytes": size,
        "flash_size_bytes": FLASH_SIZE_BYTES,
        "ota_slot_size_bytes": OTA_SLOT_SIZE_BYTES, "sha256": digest,
    }
    with open(destination + ".json", "w", encoding="utf-8", newline="\n") as file:
        json.dump(manifest, file, indent=2, sort_keys=True)
        file.write("\n")
    print(f"Firmware artifact: {destination} ({size} bytes, sha256={digest})")


env.AddPostAction("$BUILD_DIR/${PROGNAME}.bin", copy_firmware_bin)
