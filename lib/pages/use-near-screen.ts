"use client";

import { useEffect, useState, type RefObject } from "react";

/** Previews start a little before they scroll into view. */
const MARGIN = "400px 0px";

// One observer for all previews, because a long PDF has thousands of them.
let observer: IntersectionObserver | undefined;
const listeners = new WeakMap<Element, (near: boolean) => void>();

function observe(element: Element, listener: (near: boolean) => void) {
  observer ??= new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => listeners.get(target)?.(isIntersecting)), {
    rootMargin: MARGIN,
  });
  listeners.set(element, listener);
  observer.observe(element);
  return () => {
    listeners.delete(element);
    observer?.unobserve(element);
  };
}

export function useNearScreen(element: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => (element.current ? observe(element.current, setNear) : undefined), [element]);
  return near;
}
