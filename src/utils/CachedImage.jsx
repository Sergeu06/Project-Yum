import React, { useEffect, useRef, useState } from "react";
import {
  getCachedImageUrl,
  getNamedAssetImageCandidates,
} from "./imageCache";

const CachedImage = React.memo(function CachedImage({
  name,
  src,
  preferLocal = false,
  assetType = "card",
  alt,
  className,
  onContextMenu,
  onDragStart,
  onError,
  ...props
}) {
  const [resolvedSrc, setResolvedSrc] = useState(src);
  const localCandidatesRef = useRef([]);

  useEffect(() => {
    let active = true;

    if (!src && !name) {
      setResolvedSrc(src);
      return () => {};
    }

    const localCandidates = preferLocal
      ? getNamedAssetImageCandidates({
          name,
          fallbackUrl: src,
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

    Promise.resolve(getCachedImageUrl(src))
      .then((url) => {
        if (!active) return;
        setResolvedSrc(url || src);
      })
      .catch(() => {
        if (!active) return;
        setResolvedSrc(src);
      });

    return () => {
      active = false;
    };
  }, [src, name, preferLocal, assetType]);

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

  const handleImageError = (event) => {
    const localCandidates = localCandidatesRef.current;
    const currentIndex = localCandidates.findIndex(
      (candidate) => candidate === resolvedSrc
    );
    const nextLocalCandidate =
      currentIndex >= 0 ? localCandidates[currentIndex + 1] : null;

    if (nextLocalCandidate) {
      setResolvedSrc(nextLocalCandidate);
      if (onError) {
        onError(event);
      }
      return;
    }

    if (src && resolvedSrc !== src) {
      Promise.resolve(getCachedImageUrl(src))
        .then((url) => {
          setResolvedSrc(url || src);
        })
        .catch(() => {
          setResolvedSrc(src);
        });
    }

    if (onError) {
      onError(event);
    }
  };

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      draggable={false}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onError={handleImageError}
      {...props}
    />
  );
});

export default CachedImage;
