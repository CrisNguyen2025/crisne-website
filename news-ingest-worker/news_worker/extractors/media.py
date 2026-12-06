from __future__ import annotations

import asyncio
import shutil
import subprocess
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import httpx
from google import genai
from google.genai import types
from groq import Groq
import yt_dlp

from news_worker.config import Settings
from news_worker.ssrf import assert_public_url


MAX_WHISPER_BYTES = 24 * 1024 * 1024
MAX_MEDIA_DOWNLOAD_BYTES = 100 * 1024 * 1024
MAX_MEDIA_REDIRECTS = 3
YTDLP_SOCKET_TIMEOUT_SECONDS = 20
LLM_API_TIMEOUT_SECONDS = 90.0


def _build_ydl_opts(settings: Settings | None = None, **extra: Any) -> dict[str, Any]:
    ydl_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "no_color": True,
        "noplaylist": True,
        "socket_timeout": YTDLP_SOCKET_TIMEOUT_SECONDS,
        **extra,
    }
    proxy_url = settings.media_proxy_url.strip() if settings else ""
    if proxy_url:
        ydl_opts["proxy"] = proxy_url
    return ydl_opts


def _download_direct_media_sync(
    media_url: str,
    dest_path: Path,
    settings: Settings | None = None,
) -> Path:
    proxy_url = settings.media_proxy_url.strip() if settings else ""
    current = media_url
    with httpx.Client(
        timeout=float(YTDLP_SOCKET_TIMEOUT_SECONDS),
        follow_redirects=False,
        proxy=proxy_url or None,
    ) as client:
        for _ in range(MAX_MEDIA_REDIRECTS + 1):
            assert_public_url(current)
            with client.stream("GET", current) as response:
                if 300 <= response.status_code < 400:
                    location = response.headers.get("location")
                    if not location:
                        break
                    current = urljoin(current, location)
                    continue
                response.raise_for_status()
                declared_length = response.headers.get("content-length")
                if (
                    declared_length
                    and declared_length.strip().isdigit()
                    and int(declared_length.strip()) > MAX_MEDIA_DOWNLOAD_BYTES
                ):
                    raise RuntimeError("File media vượt giới hạn kích thước tải (100MB).")

                received = 0
                with dest_path.open("wb") as out:
                    for chunk in response.iter_bytes():
                        received += len(chunk)
                        if received > MAX_MEDIA_DOWNLOAD_BYTES:
                            raise RuntimeError("File media vượt giới hạn kích thước tải (100MB).")
                        out.write(chunk)
                return dest_path
    raise RuntimeError("Quá nhiều redirect khi tải file media.")


def _format_upload_date(raw: str | None) -> str | None:
    if raw and len(raw) == 8 and raw.isdigit():
        return f"{raw[:4]}-{raw[4:6]}-{raw[6:8]}T00:00:00Z"
    return None


def _fetch_video_metadata_sync(url: str, settings: Settings | None = None) -> dict[str, Any]:
    assert_public_url(url)
    ydl_opts = _build_ydl_opts(settings, skip_download=True, socket_timeout=15)
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False) or {}
    return {
        "title": info.get("title"),
        "author": info.get("uploader") or info.get("channel"),
        "thumbnail_url": info.get("thumbnail"),
        "description": info.get("description") or "",
        "duration": info.get("duration"),
        "published_at": _format_upload_date(info.get("upload_date")),
        "is_audio_only": _is_audio_only(info.get("formats")),
    }


def _is_audio_only(formats: Any) -> bool:
    if not isinstance(formats, list) or not formats:
        return False
    return all(
        isinstance(fmt, dict) and (fmt.get("vcodec") or "none") == "none" for fmt in formats
    )


async def fetch_video_metadata(url: str, settings: Settings | None = None) -> dict[str, Any]:
    return await asyncio.to_thread(_fetch_video_metadata_sync, url, settings)


def _find_downloaded_file(directory: Path, prefix: str) -> Path:
    candidates = sorted(
        p for p in directory.iterdir() if p.is_file() and p.name.startswith(prefix)
    )
    if not candidates:
        raise RuntimeError(f"Không tìm thấy file tải về trong {directory}")
    return candidates[0]


def _transcribe_audio_sync(
    url: str,
    tmp_dir: str,
    settings: Settings,
    duration: float | None = None,
    media_url: str | None = None,
    local_media_path: Path | None = None,
) -> str:
    groq_keys = settings.get_groq_keys()
    if not groq_keys:
        raise RuntimeError("Thiếu GROQ_API_KEY cho bước Whisper.")
    if duration is not None and duration > settings.max_video_duration_seconds:
        raise RuntimeError(
            f"Video dài {int(duration)}s vượt giới hạn {settings.max_video_duration_seconds}s."
        )
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin is None:
        raise RuntimeError("Không tìm thấy ffmpeg trên máy để tách audio.")

    tmp_path = Path(tmp_dir)
    if local_media_path is not None and local_media_path.exists():
        src_file = local_media_path
    elif media_url:
        src_file = _download_direct_media_sync(
            media_url, tmp_path / "audio_src.bin", settings=settings
        )
    else:
        assert_public_url(url)
        ydl_opts = _build_ydl_opts(
            settings,
            max_filesize=MAX_MEDIA_DOWNLOAD_BYTES,
            format="bestaudio/best",
            outtmpl=str(tmp_path / "audio_src.%(ext)s"),
        )
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])
        src_file = _find_downloaded_file(tmp_path, "audio_src")

    mp3_file = tmp_path / "audio_16k.mp3"

    proc = subprocess.run(  # noqa: S603 -- fixed ffmpeg arguments and validated local temp paths, shell=False
        [
            ffmpeg_bin,
            "-nostdin",
            "-y",
            "-protocol_whitelist",
            "file,pipe",
            "-i",
            str(src_file),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-b:a",
            "32k",
            str(mp3_file),
        ],
        capture_output=True,
        text=True,
        timeout=120,
    )
    if proc.returncode != 0 or not mp3_file.exists():
        raise RuntimeError(f"ffmpeg chuyển đổi audio thất bại: {proc.stderr[:240]}")

    if mp3_file.stat().st_size > MAX_WHISPER_BYTES:
        raise RuntimeError("File audio nén vẫn vượt giới hạn kích thước Whisper (24MB).")

    audio_bytes = mp3_file.read_bytes()
    last_exc: Exception | None = None
    for api_key in groq_keys:
        try:
            client = Groq(api_key=api_key, timeout=LLM_API_TIMEOUT_SECONDS)
            transcription = client.audio.transcriptions.create(
                model=settings.whisper_model,
                file=(mp3_file.name, audio_bytes),
                response_format="text",
            )
            return str(transcription).strip()
        except Exception as exc:
            last_exc = exc
    raise last_exc or RuntimeError("Groq Whisper thất bại.")


async def transcribe_audio_with_whisper(
    url: str,
    tmp_dir: str,
    settings: Settings,
    duration: float | None = None,
    media_url: str | None = None,
    local_media_path: Path | None = None,
) -> str:
    if local_media_path is None:
        return await asyncio.to_thread(
            _transcribe_audio_sync, url, tmp_dir, settings, duration, media_url
        )
    return await asyncio.to_thread(
        _transcribe_audio_sync, url, tmp_dir, settings, duration, media_url, local_media_path
    )


async def acquire_shared_video_file(
    url: str,
    tmp_dir: str,
    settings: Settings,
    media_url: str | None = None,
) -> Path:
    return await asyncio.to_thread(
        _acquire_video_file_sync, url, Path(tmp_dir), settings, media_url
    )


def _acquire_video_file_sync(
    url: str,
    tmp_path: Path,
    settings: Settings,
    media_url: str | None,
) -> Path:
    if media_url:
        return _download_direct_media_sync(media_url, tmp_path / "video_src.mp4", settings=settings)
    assert_public_url(url)
    ydl_opts = _build_ydl_opts(
        settings,
        max_filesize=MAX_MEDIA_DOWNLOAD_BYTES,
        format="bestvideo[height<=720][ext=mp4]/best[height<=720]/best",
        outtmpl=str(tmp_path / "video_src.%(ext)s"),
    )
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.download([url])
    return _find_downloaded_file(tmp_path, "video_src")


def _extract_video_frames_sync(
    ffmpeg_bin: str,
    video_file: Path,
    tmp_path: Path,
    duration: float | None,
    settings: Settings,
) -> list[Path]:
    scene_pattern = str(tmp_path / "slide_%02d.jpg")
    subprocess.run(  # noqa: S603 -- fixed ffmpeg arguments and validated local temp paths, shell=False
        [
            ffmpeg_bin,
            "-nostdin",
            "-y",
            "-protocol_whitelist",
            "file,pipe",
            "-i",
            str(video_file),
            "-vf",
            "select='gt(scene,0.3)',scale='min(1024,iw)':-2",
            "-vsync",
            "vfr",
            "-frames:v",
            str(settings.max_vision_frames),
            "-q:v",
            "4",
            scene_pattern,
        ],
        capture_output=True,
        text=True,
        timeout=120,
    )

    frame_paths = sorted(tmp_path.glob("slide_*.jpg"))
    if len(frame_paths) >= 2:
        return frame_paths

    for old in frame_paths:
        old.unlink(missing_ok=True)
    step_sec = max(1, int(max(duration or 18, 6) / settings.max_vision_frames))
    subprocess.run(  # noqa: S603 -- fixed ffmpeg arguments and validated local temp paths, shell=False
        [
            ffmpeg_bin,
            "-nostdin",
            "-y",
            "-protocol_whitelist",
            "file,pipe",
            "-i",
            str(video_file),
            "-vf",
            f"fps=1/{step_sec},scale='min(1024,iw)':-2",
            "-frames:v",
            str(settings.max_vision_frames),
            "-q:v",
            "4",
            scene_pattern,
        ],
        capture_output=True,
        text=True,
        timeout=120,
    )
    return sorted(tmp_path.glob("slide_*.jpg"))


def _compute_frame_dhash_sync(ffmpeg_bin: str, frame_path: Path) -> int | None:
    try:
        proc = subprocess.run(  # noqa: S603 -- fixed ffmpeg arguments on validated local frame
            [
                ffmpeg_bin,
                "-nostdin",
                "-v",
                "error",
                "-i",
                str(frame_path),
                "-vf",
                "scale=9:8",
                "-frames:v",
                "1",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "gray",
                "-",
            ],
            capture_output=True,
            timeout=10,
        )
    except Exception:
        return None
    if proc.returncode != 0 or len(proc.stdout) < 72:
        return None
    pixels = proc.stdout[:72]
    bits = 0
    for row in range(8):
        offset = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if pixels[offset + col] > pixels[offset + col + 1] else 0)
    return bits


def dedupe_frames_by_dhash(
    ffmpeg_bin: str,
    frame_paths: list[Path],
    hamming_threshold: int = 8,
) -> list[Path]:
    if len(frame_paths) <= 1:
        return frame_paths
    kept: list[Path] = []
    hashes: list[int] = []
    for path in frame_paths:
        dhash = _compute_frame_dhash_sync(ffmpeg_bin, path)
        if dhash is None:
            kept.append(path)
            continue
        if any((dhash ^ prev).bit_count() < hamming_threshold for prev in hashes):
            continue
        hashes.append(dhash)
        kept.append(path)
    return kept or frame_paths[:1]


def _extract_slides_vision_sync(
    url: str,
    tmp_dir: str,
    settings: Settings,
    duration: float | None = None,
    media_url: str | None = None,
    local_media_path: Path | None = None,
) -> str:
    gemini_keys = settings.get_gemini_keys()
    if not gemini_keys:
        raise RuntimeError("Thiếu GEMINI_API_KEY cho bước Vision.")
    if duration is not None and duration > settings.max_video_duration_seconds:
        raise RuntimeError(
            f"Video dài {int(duration)}s vượt giới hạn {settings.max_video_duration_seconds}s."
        )
    ffmpeg_bin = shutil.which("ffmpeg")
    if ffmpeg_bin is None:
        raise RuntimeError("Không tìm thấy ffmpeg trên máy để trích xuất frame.")

    tmp_path = Path(tmp_dir)
    video_file = (
        local_media_path
        if local_media_path is not None and local_media_path.exists()
        else _acquire_video_file_sync(url, tmp_path, settings, media_url)
    )
    raw_frames = _extract_video_frames_sync(ffmpeg_bin, video_file, tmp_path, duration, settings)
    frame_paths = dedupe_frames_by_dhash(ffmpeg_bin, raw_frames)
    if not frame_paths:
        raise RuntimeError("Không cắt được frame nào từ video.")

    prompt = (
        "Đây là các frame cắt từ một video/slide ngắn. Hãy trích xuất trung thực toàn bộ chữ, "
        "số liệu, code, tiêu đề và thông tin kỹ thuật hiển thị trên các slide/frame thành văn bản súc tích "
        "để làm tư liệu tóm tắt. Bỏ qua UI nền tảng (@handle, số like/comment/share, nút Follow/For You, watermark) "
        "và các slide/chữ chỉ kêu gọi tương tác (Follow để xem phần 2, Comment nhận link, Link bio, Giỏ hàng). "
        "Chỉ mô tả đúng nội dung xuất hiện trong ảnh, không bịa thêm."
    )
    images = [
        (frame.read_bytes(), "image/jpeg") for frame in frame_paths[: settings.max_vision_frames]
    ]
    return _ask_gemini_vision(prompt, images, settings)


def _ask_gemini_vision(
    prompt: str,
    images: list[tuple[bytes, str]],
    settings: Settings,
) -> str:
    gemini_keys = settings.get_gemini_keys()
    if not gemini_keys:
        raise RuntimeError("Thiếu GEMINI_API_KEY cho bước Vision.")
    parts: list[Any] = [prompt]
    for data, mime_type in images:
        parts.append(types.Part.from_bytes(data=data, mime_type=mime_type))

    last_exc: Exception | None = None
    for api_key in gemini_keys:
        try:
            client = genai.Client(api_key=api_key)
            response = client.models.generate_content(
                model=settings.vision_model,
                contents=parts,
            )
            return (response.text or "").strip()
        except Exception as exc:
            last_exc = exc
    raise last_exc or RuntimeError("Gemini Vision thất bại.")


async def extract_slides_with_vision(
    url: str,
    tmp_dir: str,
    settings: Settings,
    duration: float | None = None,
    media_url: str | None = None,
    local_media_path: Path | None = None,
) -> str:
    if local_media_path is None:
        return await asyncio.to_thread(
            _extract_slides_vision_sync, url, tmp_dir, settings, duration, media_url
        )
    return await asyncio.to_thread(
        _extract_slides_vision_sync, url, tmp_dir, settings, duration, media_url, local_media_path
    )


PHOTO_POST_VISION_PROMPT = (
    "Đây là các ảnh slide của một bài ảnh TikTok, xếp đúng thứ tự người đăng. Hãy trích xuất "
    "trung thực toàn bộ chữ, số liệu, code và tiêu đề kỹ thuật trên từng ảnh, ghi theo dạng "
    "'Ảnh 1: ...', 'Ảnh 2: ...'. Bỏ qua UI nền tảng (@handle, số like/comment/share, watermark) "
    "và bỏ qua các ảnh cuối chỉ kêu gọi Follow/Comment/Link bio/Giỏ hàng không có kiến thức. "
    "Chỉ mô tả đúng nội dung xuất hiện trong ảnh, không bịa thêm."
)


def _detect_image_mime(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _extract_photo_post_vision_sync(
    image_urls: list[str],
    tmp_dir: str,
    settings: Settings,
) -> str:
    if not settings.get_gemini_keys():
        raise RuntimeError("Thiếu GEMINI_API_KEY cho bước Vision.")
    tmp_path = Path(tmp_dir)
    images: list[tuple[bytes, str]] = []
    for index, image_url in enumerate(image_urls[: settings.max_photo_images], start=1):
        try:
            image_file = _download_direct_media_sync(
                image_url, tmp_path / f"photo_{index:02d}.bin", settings=settings
            )
        except Exception:  # noqa: S112 -- one broken slide must not drop the whole post
            continue
        data = image_file.read_bytes()
        mime_type = _detect_image_mime(data)
        if mime_type:
            images.append((data, mime_type))
    if not images:
        raise RuntimeError("[PHOTO_POST] Không tải được ảnh nào của bài ảnh TikTok.")
    return _ask_gemini_vision(PHOTO_POST_VISION_PROMPT, images, settings)


async def extract_photo_post_with_vision(
    image_urls: list[str],
    tmp_dir: str,
    settings: Settings,
) -> str:
    return await asyncio.to_thread(_extract_photo_post_vision_sync, image_urls, tmp_dir, settings)
