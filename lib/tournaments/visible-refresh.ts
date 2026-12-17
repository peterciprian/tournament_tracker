export function latestRequest() {
  let generation = 0;
  return {
    start() {
      const current = ++generation;
      return () => current === generation;
    },
    invalidate() {
      generation++;
    },
  };
}

export function refreshOnVisible(doc: Document, page: Window, refresh: () => void) {
  function onVisibilityChange() {
    if (doc.visibilityState === "visible") refresh();
  }
  function onPageShow(event: PageTransitionEvent) {
    if (event.persisted && doc.visibilityState === "visible") refresh();
  }
  doc.addEventListener("visibilitychange", onVisibilityChange);
  page.addEventListener("pageshow", onPageShow);
  return () => {
    doc.removeEventListener("visibilitychange", onVisibilityChange);
    page.removeEventListener("pageshow", onPageShow);
  };
}
