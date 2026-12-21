#!/usr/bin/env python3
"""Author-time Kokoro-82M narration renderer for RoCourse.

Reads a jobs file written by `scripts/generate-audio.mjs`, synthesizes each
narration section on the CPU with Kokoro-82M (Apache 2.0) in small chunks with a
short pause between them, encodes each result to mono Opus (24 kbps) with
ffmpeg, and writes it to `public/audio/<slug>/<section>-<hash>.opus`.

This runs on the author's PC only — never at build time or at runtime. The
process runs at below-normal priority and uses half the CPU threads so the
machine stays usable while it renders.

Requires the `kokoro-onnx` package (see README) and `ffmpeg` on PATH. Model files
are read from `KOKORO_MODEL_DIR` (default `~/.cache/rocourse-kokoro`) and are
downloaded once if missing.
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import subprocess
import sys
import time
import urllib.request
import wave

MODEL_URLS = {
    "kokoro-v1.0.onnx": "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx",
    "voices-v1.0.bin": "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin",
}

SAMPLE_RATE = 24000
OPUS_BITRATE = "24k"
OPUS_SAMPLE_RATE = 48000
MAX_CHUNK_CHARS = 260
CHUNK_GAP_SECONDS = 0.18
BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
CREATE_NO_WINDOW = 0x08000000


def log(message: str) -> None:
    print(message, flush=True)


def lower_priority() -> None:
    """Lower this process to below-normal priority on Windows."""
    if os.name != "nt":
        return
    try:
        kernel32 = ctypes.windll.kernel32
        kernel32.GetCurrentProcess.restype = ctypes.c_void_p
        kernel32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        kernel32.SetPriorityClass.restype = ctypes.c_int
        handle = kernel32.GetCurrentProcess()
        ok = kernel32.SetPriorityClass(handle, BELOW_NORMAL_PRIORITY_CLASS)
        log(
            "[kokoro] process priority: below normal"
            if ok
            else f"[kokoro] could not lower process priority (error {ctypes.get_last_error()})"
        )
    except Exception as error:  # pragma: no cover - platform specific
        log(f"[kokoro] could not lower process priority: {error}")


def ensure_models(model_dir: str) -> tuple[str, str]:
    os.makedirs(model_dir, exist_ok=True)
    paths = []
    for name, url in MODEL_URLS.items():
        target = os.path.join(model_dir, name)
        if not os.path.exists(target) or os.path.getsize(target) == 0:
            log(f"[kokoro] downloading {name} (~{ '310 MB' if name.endswith('.onnx') else '27 MB' }) ...")
            tmp = target + ".part"
            urllib.request.urlretrieve(url, tmp)
            os.replace(tmp, target)
        paths.append(target)
    return paths[0], paths[1]


def build_kokoro(model_path: str, voices_path: str):
    import onnxruntime as rt
    from kokoro_onnx import Kokoro

    threads = int(os.environ.get("KOKORO_THREADS") or max(1, (os.cpu_count() or 2) // 2))
    options = rt.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    session = rt.InferenceSession(
        model_path, sess_options=options, providers=["CPUExecutionProvider"]
    )
    log(f"[kokoro] CPU only, threads={threads}, providers={session.get_providers()}")
    return Kokoro.from_session(session, voices_path)


def split_chunks(narration: str, limit: int = MAX_CHUNK_CHARS) -> list[str]:
    """Split one section's narration into small speakable chunks.

    Paragraph boundaries (newlines from `toNarrationText`) are preferred.
    Longer lines are split at sentence boundaries, and any remaining oversized
    chunk is cut at a word boundary so every request stays small.
    """
    chunks: list[str] = []
    for raw_line in narration.split("\n"):
        line = raw_line.strip()
        if not line:
            continue
        if len(line) <= limit:
            chunks.append(line)
            continue
        sentence = ""
        for part in line.replace(". ", ".\n").split("\n"):
            part = part.strip()
            if not part:
                continue
            candidate = f"{sentence} {part}".strip() if sentence else part
            if len(candidate) <= limit:
                sentence = candidate
                continue
            if sentence:
                chunks.append(sentence)
                sentence = ""
            while len(part) > limit:
                cut = part.rfind(" ", 0, limit)
                if cut <= 0:
                    cut = limit
                chunks.append(part[:cut].strip())
                part = part[cut:].strip()
            sentence = part
        if sentence:
            chunks.append(sentence)
    return chunks


def synthesize_job(kokoro, job: dict) -> tuple[list, int]:
    import numpy as np

    voice = job["voice"]
    lang = job["lang"]
    chunks = split_chunks(job["narration"])
    if not chunks:
        raise ValueError("empty narration")
    pieces = []
    for index, chunk in enumerate(chunks):
        audio, sample_rate = kokoro.create(
            chunk,
            voice=voice,
            speed=1.0,
            lang=lang,
            sentence_pause=0.25,
            clause_pause=0.1,
        )
        if sample_rate != SAMPLE_RATE:
            raise ValueError(f"unexpected sample rate {sample_rate}")
        pieces.append(np.asarray(audio, dtype=np.float32))
        if index < len(chunks) - 1:
            pieces.append(
                np.zeros(int(CHUNK_GAP_SECONDS * SAMPLE_RATE), dtype=np.float32)
            )
    return pieces, SAMPLE_RATE


def write_wav(path: str, pieces: list) -> None:
    import numpy as np

    audio = np.concatenate(pieces) if len(pieces) > 1 else pieces[0]
    pcm = (np.clip(audio, -1.0, 1.0) * 32767.0).astype(np.int16)
    with wave.open(path, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(SAMPLE_RATE)
        handle.writeframes(pcm.tobytes())


def encode_opus(wav_path: str, out_path: str) -> None:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    tmp_path = out_path + ".part"
    command = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        wav_path,
        "-map_metadata",
        "-1",
        "-ac",
        "1",
        "-ar",
        str(OPUS_SAMPLE_RATE),
        "-c:a",
        "libopus",
        "-b:a",
        OPUS_BITRATE,
        "-vbr",
        "on",
        "-application",
        "audio",
        "-f",
        "opus",
        tmp_path,
    ]
    creationflags = (BELOW_NORMAL_PRIORITY_CLASS | CREATE_NO_WINDOW) if os.name == "nt" else 0
    try:
        result = subprocess.run(
            command, check=False, creationflags=creationflags, capture_output=True, text=True
        )
        if result.returncode != 0 or not os.path.exists(tmp_path) or os.path.getsize(tmp_path) == 0:
            detail = (result.stderr or result.stdout or "").strip()[:300]
            raise RuntimeError(f"ffmpeg failed ({result.returncode}): {detail}")
        os.replace(tmp_path, out_path)
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def main() -> int:
    parser = argparse.ArgumentParser(description="Render RoCourse narration with Kokoro-82M on CPU.")
    parser.add_argument("--jobs", required=True, help="Path to the jobs JSON file")
    parser.add_argument("--public-dir", required=True, help="Repo public/ directory")
    parser.add_argument("--wav-dir", required=True, help="Temporary directory for WAV files")
    parser.add_argument("--results", required=True, help="Where to write the results JSON")
    parser.add_argument("--pause", type=float, default=0.06, help="Pause in seconds between synthesis calls")
    parser.add_argument("--model-dir", default=os.environ.get("KOKORO_MODEL_DIR") or os.path.expanduser("~/.cache/rocourse-kokoro"))
    args = parser.parse_args()

    lower_priority()
    os.makedirs(args.wav_dir, exist_ok=True)

    with open(args.jobs, "r", encoding="utf-8") as handle:
        jobs = json.load(handle)

    results = {"generated": [], "failed": []}
    if not jobs:
        with open(args.results, "w", encoding="utf-8") as handle:
            json.dump(results, handle)
        log("[kokoro] no jobs to render")
        return 0

    try:
        model_path, voices_path = ensure_models(args.model_dir)
        kokoro = build_kokoro(model_path, voices_path)
    except Exception as error:
        log(f"[kokoro] failed to load Kokoro-82M: {error}")
        return 1

    total = len(jobs)
    started = time.time()
    for position, job in enumerate(jobs, start=1):
        job_started = time.time()
        wav_path = os.path.join(args.wav_dir, f"{job['id']}.wav")
        out_path = os.path.join(args.public_dir, job["file"])
        try:
            pieces, _ = synthesize_job(kokoro, job)
            write_wav(wav_path, pieces)
            encode_opus(wav_path, out_path)
            size = os.path.getsize(out_path)
            results["generated"].append({"id": job["id"], "file": job["file"], "bytes": size})
            took = time.time() - job_started
            elapsed = time.time() - started
            log(
                f"[kokoro] {position}/{total} {job['slug']} step-{job['section'] + 1} "
                f"{job['chars']} chars -> {size / 1024:.0f} KB in {took:.1f}s "
                f"(elapsed {int(elapsed // 60)}m{int(elapsed % 60):02d}s)"
            )
        except Exception as error:
            results["failed"].append(
                {
                    "id": job["id"],
                    "slug": job["slug"],
                    "section": job["section"],
                    "error": str(error),
                }
            )
            log(f"[kokoro] {position}/{total} FAILED {job['slug']} step-{job['section'] + 1}: {error}")
        finally:
            if os.path.exists(wav_path):
                try:
                    os.remove(wav_path)
                except OSError:
                    pass
        # Small pause between sections so the machine stays responsive.
        time.sleep(max(0.0, args.pause))

    with open(args.results, "w", encoding="utf-8") as handle:
        json.dump(results, handle, indent=2)

    elapsed = time.time() - started
    log(
        f"[kokoro] finished {total} job(s) in {int(elapsed // 60)}m{int(elapsed % 60):02d}s: "
        f"{len(results['generated'])} generated, {len(results['failed'])} failed"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
