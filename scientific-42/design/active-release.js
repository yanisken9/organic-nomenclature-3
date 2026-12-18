(() => {
  const project = new URL("../", document.currentScript.src);
  const oldEngine = new URL("mulermoc-nom-57.html", project);
  const original = { path: "mulermoc-nom-59.html", hash: "7c2bbdfa51f5a764eb481a88783caf6c4fe7510a412c1ed880d50357d4510a5c" };
  const candidate = { path: "mulermoc-nom-59-ester-4d490ca09af0.html", hash: "c5e339c10fd706e067abba86e58e3d6b93d4f42ea94429c815532e4f52d5b243" };
  const version = "59.21";
  const engineLinks = "a[data-active-engine][href], .lessons a.action[href], a[data-unified-repair][href]";
  const pendingStyle = document.createElement("style");
  pendingStyle.textContent = engineLinks + " { visibility: hidden; }";
  document.head.append(pendingStyle);

  async function verified(entry) {
    try {
      const url = new URL(entry.path, project);
      const response = await fetch(url, { mode: "same-origin", redirect: "error",
        cache: "no-store", signal: AbortSignal.timeout(5000) });
      if (!response.ok) return null;
      const bytes = await response.arrayBuffer();
      const title = /<title>\s*([^<]+)<\/title>/i.exec(new TextDecoder().decode(bytes))?.[1];
      if (!title?.startsWith("Namelecule v" + version + " — ")) return null;
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        value => value.toString(16).padStart(2, "0")).join("");
      return digest === entry.hash ? url : null;
    } catch {
      return null;
    }
  }

  async function select() {
    const unified = await verified(candidate);
    const engine = unified || await verified(original);
    return Object.freeze({
      available: Boolean(engine),
      unified: Boolean(unified),
      label: "Namelecule v59.21 — HTML/JS • Τελευταίος συγχρονισμός 26 Νοε 2026",
      runtimeURL(href) {
        const url = new URL(href, document.baseURI);
        if (url.origin === oldEngine.origin && url.pathname === oldEngine.pathname) {
          if (!engine) throw new Error("Δεν επαληθεύτηκε η εφαρμογή του μαθήματος.");
          url.pathname = engine.pathname;
        }
        return url;
      }
    });
  }

  const ready = select();
  window.NameleculeRelease = Object.freeze({ ready });
  document.addEventListener("DOMContentLoaded", async () => {
    const active = await ready;
    for (const link of document.querySelectorAll(engineLinks)) {
      try {
        const url = active.runtimeURL(link.href);
        if (link.hasAttribute("data-unified-repair") && active.unified) {
          url.searchParams.set("unified", "1");
        }
        link.href = url.href;
      } catch {
        link.removeAttribute("href");
        link.setAttribute("aria-disabled", "true");
      }
    }
    const status = document.getElementById("active-release-status");
    if (status && active.available) {
      status.textContent = active.label;
      status.hidden = false;
    }
    pendingStyle.remove();
  }, { once: true });
})();
