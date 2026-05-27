import argparse
import os
import re

from PIL import Image

SIZES = [1024, 512, 256]
IMAGE_EXT = ".png"
ALPHA_THRESHOLD = 8
CONTENT_MAX_WIDTH_RATIO = 0.76
CONTENT_MAX_HEIGHT_RATIO = 0.78
BOTTOM_PADDING_RATIO = 0.055
DEFAULT_VARIANT_DIR = "mobile"
RESIZED_SUFFIX_RE = re.compile(
    r"^(?P<base>.+)\s(?P<size>1024|512|256)$",
    re.IGNORECASE,
)


def ensure_card_folders(base_folder: str) -> None:
    for size in SIZES:
        os.makedirs(os.path.join(base_folder, str(size)), exist_ok=True)


def is_resized_name(filename: str) -> bool:
    if not filename.lower().endswith(IMAGE_EXT):
        return False
    stem = os.path.splitext(filename)[0]
    return RESIZED_SUFFIX_RE.match(stem) is not None


def get_visible_bbox(image: Image.Image):
    alpha = image.getchannel("A")
    mask = alpha.point(lambda value: 255 if value > ALPHA_THRESHOLD else 0)
    return mask.getbbox()


def normalize_card_art(image: Image.Image, size: int) -> Image.Image:
    bbox = get_visible_bbox(image)
    if not bbox:
        return image.resize((size, size), Image.LANCZOS)

    cropped = image.crop(bbox)
    cropped_width, cropped_height = cropped.size

    max_width = max(1, round(size * CONTENT_MAX_WIDTH_RATIO))
    max_height = max(1, round(size * CONTENT_MAX_HEIGHT_RATIO))
    scale = min(max_width / cropped_width, max_height / cropped_height)

    target_width = max(1, round(cropped_width * scale))
    target_height = max(1, round(cropped_height * scale))
    resized = cropped.resize((target_width, target_height), Image.LANCZOS)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    x = (size - target_width) // 2
    bottom_padding = round(size * BOTTOM_PADDING_RATIO)
    y = max(0, size - bottom_padding - target_height)
    canvas.alpha_composite(resized, (x, y))
    return canvas


def resize_to_fit(
    image: Image.Image,
    max_width: int | None,
    max_height: int | None,
    upscale: bool = False,
) -> Image.Image:
    source_width, source_height = image.size
    width_ratio = max_width / source_width if max_width else None
    height_ratio = max_height / source_height if max_height else None

    scale_candidates = [ratio for ratio in (width_ratio, height_ratio) if ratio]
    scale = min(scale_candidates) if scale_candidates else 1

    if not upscale:
        scale = min(scale, 1)

    if scale <= 0:
        raise ValueError("Target size produced a non-positive scale.")

    target_width = max(1, round(source_width * scale))
    target_height = max(1, round(source_height * scale))

    if target_width == source_width and target_height == source_height:
        return image.copy()

    return image.resize((target_width, target_height), Image.LANCZOS)


def resize_images(folder: str, force: bool = False) -> None:
    ensure_card_folders(folder)

    for filename in os.listdir(folder):
        if not filename.lower().endswith(IMAGE_EXT):
            continue

        stem = os.path.splitext(filename)[0]
        if RESIZED_SUFFIX_RE.match(stem):
            print(f"[skip] already resized: {filename}")
            continue

        input_path = os.path.join(folder, filename)

        try:
            with Image.open(input_path) as img:
                img = img.convert("RGBA")

                for size in SIZES:
                    out_dir = os.path.join(folder, str(size))
                    out_path = os.path.join(out_dir, filename)

                    if (
                        not force
                        and os.path.exists(out_path)
                        and os.path.getmtime(out_path) >= os.path.getmtime(input_path)
                    ):
                        continue

                    resized = normalize_card_art(img, size)
                    resized.save(out_path, optimize=True, compress_level=9)

            print(f"[ok] processed: {filename}")
        except Exception as error:
            print(f"[error] {filename}: {error}")


def resize_contain_variants(
    folder: str,
    *,
    variant_dir: str = DEFAULT_VARIANT_DIR,
    max_width: int | None = None,
    max_height: int | None = None,
    force: bool = False,
    upscale: bool = False,
) -> None:
    if not max_width and not max_height:
        raise ValueError("contain strategy requires --max-width and/or --max-height")

    output_dir = os.path.join(folder, variant_dir)
    os.makedirs(output_dir, exist_ok=True)

    for filename in os.listdir(folder):
        input_path = os.path.join(folder, filename)

        if not os.path.isfile(input_path):
            continue
        if not filename.lower().endswith(IMAGE_EXT):
            continue

        out_path = os.path.join(output_dir, filename)
        if (
            not force
            and os.path.exists(out_path)
            and os.path.getmtime(out_path) >= os.path.getmtime(input_path)
        ):
            print(f"[skip] up-to-date: {filename}")
            continue

        try:
            with Image.open(input_path) as img:
                img = img.convert("RGBA")
                resized = resize_to_fit(
                    img,
                    max_width=max_width,
                    max_height=max_height,
                    upscale=upscale,
                )
                resized.save(out_path, optimize=True, compress_level=9)
            print(f"[ok] processed contain variant: {filename}")
        except Exception as error:
            print(f"[error] {filename}: {error}")


def cleanup_resized_files(root_folder: str, dry_run: bool = False) -> None:
    deleted = 0
    scanned = 0

    for dirpath, _, filenames in os.walk(root_folder):
        for filename in filenames:
            scanned += 1
            if not is_resized_name(filename):
                continue

            full_path = os.path.join(dirpath, filename)

            if dry_run:
                print(f"[dry-run] would delete: {full_path}")
                continue

            try:
                os.remove(full_path)
                deleted += 1
                print(f"[deleted] {full_path}")
            except Exception as error:
                print(f"[error] could not delete {full_path}: {error}")

    if dry_run:
        print(f"\nDone (dry-run). Scanned files: {scanned}.")
    else:
        print(f"\nDone. Scanned files: {scanned}. Deleted: {deleted}.")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=(
            "Normalize card art and resize PNG images into /1024 /512 /256. "
            "Optionally clean old resized files."
        )
    )
    parser.add_argument("folder", help="Path to the source PNG folder")
    parser.add_argument(
        "--mode",
        choices=["resize", "cleanup", "both"],
        default="resize",
        help="resize=create versions, cleanup=remove old suffixed versions, both=run resize then cleanup",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Only for cleanup mode: print what would be deleted",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rewrite existing generated images even if they are newer than the source",
    )
    parser.add_argument(
        "--resize-strategy",
        choices=["card", "contain"],
        default="card",
        help="card=existing square card normalization, contain=preserve aspect ratio within max width/height",
    )
    parser.add_argument(
        "--variant-dir",
        default=DEFAULT_VARIANT_DIR,
        help="Output subdirectory for contain strategy",
    )
    parser.add_argument(
        "--max-width",
        type=int,
        default=None,
        help="Max width for contain strategy",
    )
    parser.add_argument(
        "--max-height",
        type=int,
        default=None,
        help="Max height for contain strategy",
    )
    parser.add_argument(
        "--upscale",
        action="store_true",
        help="Allow contain strategy to upscale small source images",
    )

    args = parser.parse_args()
    folder = os.path.abspath(args.folder)

    if not os.path.isdir(folder):
        raise SystemExit(f"Folder not found: {folder}")

    if args.mode in ("resize", "both"):
        if args.resize_strategy == "card":
            resize_images(folder, force=args.force)
        else:
            resize_contain_variants(
                folder,
                variant_dir=args.variant_dir,
                max_width=args.max_width,
                max_height=args.max_height,
                force=args.force,
                upscale=args.upscale,
            )

    if args.mode in ("cleanup", "both"):
        cleanup_resized_files(folder, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
