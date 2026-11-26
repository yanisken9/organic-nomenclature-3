(() => {
  const release = Object.freeze({
    engineVersion: "59.21",
    interfaceName: "HTML/JS",
    syncedOn: "2026-11-26",
  });
  const project = new URL("../", document.currentScript.src);
  const legacyEngine = new URL("mulermoc-nom-57.html", project);
  const engineLinks = "a[data-active-engine][href], .lessons a.action[href]";
  const pendingStyle = document.createElement("style");
  pendingStyle.textContent = engineLinks + " { visibility: hidden; }";
  document.head.append(pendingStyle);

  async function verifyRelease() {
    const version = /^(\d+)\.\d+$/.exec(release.engineVersion);
    const syncDate = new Date(release.syncedOn + "T00:00:00Z");
    if (!version || release.interfaceName !== "HTML/JS" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(release.syncedOn) ||
        !Number.isFinite(syncDate.getTime()) ||
        syncDate.toISOString().slice(0, 10) !== release.syncedOn) return null;

    const engine = new URL("mulermoc-nom-" + version[1] + ".html", project);
    const response = await fetch(engine, {
      mode: "same-origin", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const title = /<title>\s*([^<]+)<\/title>/i.exec(await response.text())?.[1];
    if (!title?.startsWith("Namelecule v" + release.engineVersion + " — ")) return null;

    return Object.freeze({
      runtimeURL(href) {
        const url = new URL(href, document.baseURI);
        if (url.origin === legacyEngine.origin && url.pathname === legacyEngine.pathname) {
          url.pathname = engine.pathname;
          url.searchParams.set("v", "education-completion-20261126");
        }
        return url;
      },
      label: "Namelecule v" + release.engineVersion + " — " + release.interfaceName +
        " • Τελευταίος συγχρονισμός " + new Intl.DateTimeFormat("el-GR", {
          dateStyle: "medium", timeZone: "UTC",
        }).format(syncDate),
    });
  }

  const ready = verifyRelease().catch(() => null);
  window.NameleculeRelease = Object.freeze({ ready });
  document.addEventListener("DOMContentLoaded", async () => {
    try {
      const active = await ready;
      if (!active) return;
      for (const link of document.querySelectorAll(engineLinks)) link.href = active.runtimeURL(link.href);
      const status = document.getElementById("active-release-status");
      if (status) {
        status.textContent = active.label;
        status.hidden = false;
      }
    } finally {
      pendingStyle.remove();
    }
  }, { once: true });
})();
