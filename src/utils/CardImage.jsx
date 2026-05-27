import React, { useEffect, useRef, useState } from "react";
import {
  getCachedImageUrl,
  getNamedAssetImageCandidates,
} from "./imageCache";

function getViewportWidth() {
  if (typeof window === "undefined") return 0;
  return (
    window.innerWidth ||
    document.documentElement?.clientWidth ||
    document.body?.clientWidth ||
    0
  );
}

function getPreferredCardSize(targetWidth) {
  const viewportWidth = getViewportWidth();
  const isMobileViewport = viewportWidth > 0 && viewportWidth <= 768;

  if (isMobileViewport) {
    if (targetWidth <= 520) {
      return 256;
    }

    if (targetWidth <= 900) {
      return 512;
    }

    return 1024;
  }

  if (targetWidth <= 260) {
    return 256;
  }

  if (targetWidth <= 600) {
    return 512;
  }

  return 1024;
}

function toCssUrl(src) {
  if (!src) return "none";
  return `url("${String(src).replace(/"/g, '\\"')}")`;
}

const CardImage = React.memo(function CardImage({
  name,
  fallbackSrc,
  preferLocal = true,
  assetType = "card",
  alt,
  className,
  onContextMenu,
  onDragStart,
  ...props
}) {
  const [resolvedSrc, setResolvedSrc] = useState(fallbackSrc);
  const [isLoaded, setIsLoaded] = useState(false);
  const [preferredSize, setPreferredSize] = useState(null);
  const imageRef = useRef(null);
  const localCandidatesRef = useRef([]);

  useEffect(() => {
    if (!imageRef.current) return () => {};

    const updatePreferredSize = () => {
      const rect = imageRef.current?.getBoundingClientRect();
      if (!rect?.width) return;
      const dpr = window.devicePixelRatio || 1;
      const target = rect.width * dpr;
      setPreferredSize(getPreferredCardSize(target));
    };

    updatePreferredSize();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updatePreferredSize);
      return () => {
        window.removeEventListener("resize", updatePreferredSize);
      };
    }

    const observer = new ResizeObserver(() => updatePreferredSize());
    observer.observe(imageRef.current);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;

    if (!name && !fallbackSrc) {
      setResolvedSrc(fallbackSrc);
      setIsLoaded(false);
      return () => {};
    }

    const localCandidates = preferLocal
      ? getNamedAssetImageCandidates({
          name,
          fallbackUrl: fallbackSrc,
          preferredSize,
          assetType,
        })
      : [];

    localCandidatesRef.current = localCandidates;

    if (localCandidates.length > 0) {
      setResolvedSrc(localCandidates[0]);
      return () => {
        active = false;
      };
    }

    Promise.resolve(getCachedImageUrl(fallbackSrc))
      .then((url) => {
        if (!active) return;
        setResolvedSrc(url || fallbackSrc);
      })
      .catch(() => {
        if (!active) return;
        setResolvedSrc(fallbackSrc);
      });

    return () => {
      active = false;
    };
  }, [name, fallbackSrc, preferLocal, preferredSize, assetType]);

  useEffect(() => {
    let active = true;

    if (!resolvedSrc) {
      setIsLoaded(false);
      return () => {};
    }

    setIsLoaded(false);
    const img = new Image();

    const finish = (loaded) => {
      if (!active) return;
      setIsLoaded(loaded);
    };

    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = resolvedSrc;

    if (img.complete) {
      finish(img.naturalWidth > 0);
    }

    return () => {
      active = false;
      img.onload = null;
      img.onerror = null;
    };
  }, [resolvedSrc]);

  useEffect(() => {
    const wrapper = imageRef.current?.parentElement;
    if (!wrapper) return undefined;

    wrapper.style.setProperty(
      "--cp-card-img",
      toCssUrl(resolvedSrc || fallbackSrc)
    );

    return () => {
      wrapper.style.removeProperty("--cp-card-img");
    };
  }, [fallbackSrc, resolvedSrc]);

  const handleImageError = () => {
    const localCandidates = localCandidatesRef.current;
    const currentIndex = localCandidates.findIndex(
      (candidate) => candidate === resolvedSrc
    );
    const nextLocalCandidate =
      currentIndex >= 0 ? localCandidates[currentIndex + 1] : null;

    if (nextLocalCandidate) {
      setResolvedSrc(nextLocalCandidate);
      return;
    }

    if (fallbackSrc && resolvedSrc !== fallbackSrc) {
      Promise.resolve(getCachedImageUrl(fallbackSrc))
        .then((url) => {
          setResolvedSrc(url || fallbackSrc);
        })
        .catch(() => {
          setResolvedSrc(fallbackSrc);
        });
      return;
    }

    setIsLoaded(false);
  };

  const handleContextMenu = (event) => {
    event.preventDefault();
    if (onContextMenu) {
      onContextMenu(event);
    }
  };

  const handleDragStart = (event) => {
    event.preventDefault();
    if (onDragStart) {
      onDragStart(event);
    }
  };

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      data-loaded={isLoaded}
      decoding="async"
      draggable={false}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onError={handleImageError}
      ref={imageRef}
      {...props}
    />
  );
});

export default CardImage;
