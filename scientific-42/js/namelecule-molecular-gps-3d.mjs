/* Indexed JSmol view. The GPS remains the owner of the route and verdict. */
const root = new URL("../", import.meta.url);
const runtime = new URL("js/vendor/jsmol/namelecule-20261031-r1/", root);
const access = new Map(), models = new Map();
const holderViews = new WeakMap();
const supportedJSmol = new Set(["16.4.23", "16.5.11"]);
const manifestSHA256 = "e469fdc330a5f2c525ea20ea9cef7125b4fc9a9a9d4208262dffdd9536de8119";
let catalogPromise, libraryPromise, serial = 0;

function requireModel(ok, detail) {
  if (!ok) throw new Error(detail);
}

export async function fetch3DModel(entry) {
  const catalog = window.NameleculePresentationCatalog;
  catalogPromise ??= catalog.verifiedBytes("games/assets/gps-sc41-3d/manifest.json", manifestSHA256)
    .then(bytes => JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes)))
    .catch(error => { catalogPromise = undefined; throw error; });
  const data = await catalogPromise;
  requireModel(data.schemaVersion === 1 && window.NameleculeMolecularGPSEngine.isVerifiedEntry(entry), "Εγγραφή GPS");
  const row = Object.hasOwn(data.molecules, entry.moleculeId) && data.molecules[entry.moleculeId];
  if (!row || row.identityStatus === "unresolved" || !row.stereo?.passed || row.stereo.sdfSHA256 !== row.sdfSHA256) return null;
  const derived = row.identityStatus === "gps-derived-v3000";
  const permittedSource = derived ? /^[a-z0-9_]+$/u.test(entry.moleculeId) &&
    row.sdf === "games/assets/gps-sc41-3d/derived/" + entry.moleculeId + ".sdf" &&
    row.provenance?.graphSha256 === entry.sourceSHA256 : /^mols\/[\w/-]+\.sdf$/u.test(row.sdf);
  requireModel(row.assessmentSHA256 === entry.sourceSHA256 && permittedSource, "Ταυτότητα πηγής");
  return row;
}

function source3D(row) {
  if (!models.has(row.sdfSHA256)) {
    const source = window.NameleculePresentationCatalog.verifiedBytes(row.sdf, row.sdfSHA256)
      .then(bytes => new TextDecoder("utf-8", {fatal:true}).decode(bytes))
      .catch(error => { models.delete(row.sdfSHA256); throw error; });
    models.set(row.sdfSHA256, source);
  }
  return models.get(row.sdfSHA256);
}

function jsmol() {
  if (window.Jmol?.getAppletHtml) return Promise.resolve(window.Jmol);
  libraryPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("JSmol.min.js", runtime).href;
    script.onload = () => window.Jmol?.getAppletHtml ? resolve(window.Jmol) : reject(Error("JSmol"));
    script.onerror = () => { script.remove(); reject(Error("JSmol")); };
    document.head.append(script);
  }).catch(error => { libraryPromise = undefined; throw error; });
  return libraryPromise;
}

function property(jmol, applet, key, selection) {
  return JSON.parse(jmol.getPropertyAsJSON(applet, key, selection))[key];
}

function isotopeMatches(symbol, element, mass) {
  if (!mass) return symbol === element;
  if (element === "H" && mass === 2 && symbol === "D") return true;
  if (element === "H" && mass === 3 && symbol === "T") return true;
  return symbol === String(mass) + element;
}

function verifiedView(jmol, applet, row) {
  const runtime = property(jmol, applet, "appletInfo");
  const model = property(jmol, applet, "modelInfo");
  const atoms = property(jmol, applet, "atomInfo", "all");
  const bonds = property(jmol, applet, "bondInfo", "all");
  requireModel(supportedJSmol.has(runtime?.version), "Μη επαληθευμένη έκδοση JSmol " + runtime?.version);
  requireModel(model?.modelCount === 1 && model.models?.[0]?.atomCount === row.atoms.length &&
    model.models[0].bondCount === row.bonds.length && atoms?.length === row.atoms.length &&
    bonds?.length === row.bonds.length, "Πλήθος ατόμων και δεσμών του φορτωμένου μοντέλου");
  const runtimeAtoms = new Map(atoms.map(atom => [atom.atomno, atom]));
  for (const [fileIndex, element, x, y, z, charge, isotope] of row.atoms) {
    const loaded = runtimeAtoms.get(fileIndex);
    requireModel(loaded && isotopeMatches(loaded.sym,element,isotope) && loaded.atomIndex === fileIndex - 1 &&
      loaded.formalCharge === charge &&
      [x,y,z].every((v,k) => Math.abs(v - loaded.coord[k]) <= .001),
      "Δείκτης, στοιχείο ή συντεταγμένες ατόμου");
  }
  const key = (a,b) => Math.min(a,b) + ":" + Math.max(a,b);
  const runtimeBonds = new Map(bonds.map(bond => [key(bond.atom1.atomno,bond.atom2.atomno),bond]));
  const bondIndices = new Map();
  for (const [id,a,b,order] of row.bonds) {
    const bond = runtimeBonds.get(key(a,b));
    requireModel(bond?.order === order && Number.isSafeInteger(bond._bpt) &&
      bond.atom1.atomIndex === bond.atom1.atomno - 1 && bond.atom2.atomIndex === bond.atom2.atomno - 1,
      "Ταυτότητα ή τάξη δεσμού");
    bondIndices.set(id,bond._bpt);
  }
  return bondIndices;
}

function invariantTargets(ids, groups) {
  const included = new Set(ids);
  const result = new Set();
  for (const id of included) {
    const targets = groups[id];
    requireModel(Array.isArray(targets) && targets.length, "Άγνωστος στόχος 3D");
    if (targets.length > 1) {
      // A set-valued hydrogen correspondence is exact only when every
      // member of that orbit is part of the same visible semantic action.
      const orbit = Object.entries(groups).filter(([, values]) =>
        values.length === targets.length && values.every((value,index) => value === targets[index]));
      requireModel(orbit.length === targets.length && orbit.every(([key]) => included.has(Number(key))),
        "Μερική επιλογή ισοδύναμων ατόμων ή δεσμών");
    }
    for (const target of targets) result.add(target);
  }
  return [...result];
}

function selectionSet(indices, count, start, end) {
  requireModel(indices.every(index => Number.isSafeInteger(index) && index >= 0 && index < count),
    "Δείκτης επιλογής JSmol εκτός του μοντέλου");
  return start + [...new Set(indices)].sort((a,b) => a-b).join(" ") + end;
}
const assessmentTokens = { neutral:"selected", correct:"correct", incorrect:"incorrect" };
const jmolInk = hex => "[x"+hex.slice(1)+"]";
const accents = new Map([
  ["turquoise",{ atom:"[x00C9DC]",label:"#006f79" }],
  ["gold",{ atom:"[xFFBF00]",label:"#795300" }],
  ["violet",{ atom:"[xAC72ED]",label:"#643599" }],
]);
const accent = accents.get(new URLSearchParams(location.search).get("gpsMark")) ?? accents.get("turquoise");

function add(tag, className, parent) {
  const value = document.createElement(tag);
  if (className) value.className = className;
  parent?.append(value);
  return value;
}

function svg(tag, attributes) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key,value] of Object.entries(attributes)) element.setAttribute(key,value);
  return element;
}

function segmentDistance(x, y, a, b) {
  const dx = b.x-a.x, dy = b.y-a.y;
  const lengthSquared = dx*dx+dy*dy;
  const t = lengthSquared ? Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/lengthSquared)) : 0;
  return Math.hypot(x-a.x-t*dx, y-a.y-t*dy);
}

function retireApplet(jmol, name, instance) {
  if (!instance) return;
  try { jmol._destroy(instance); }
  finally {
    for (const [key,value] of Object.entries(jmol._applets || {})) {
      if (value === instance) delete jmol._applets[key];
    }
    if (window[name] === instance) delete window[name];
  }
}

export function viewFor(element) { return holderViews.get(element); }

window.NameleculeGPS3DModelReady = (name, ...args) => access.get(String(name))?.loaded(args);

export function mount3D(row, carbonIds, accessor, requestLayout) {
  const styles = getComputedStyle(document.documentElement);
  const assessment = Object.fromEntries(Object.entries(assessmentTokens).map(([status, token]) =>
    [status, styles.getPropertyValue("--nl-gps-"+token+"-ink").trim()]));
  const assessmentInk = status => assessment[status] || assessment.neutral;
  let name = "";
  const element = add("div", "nl-gps-3d");
  element.dataset.gpsRepresentation = "threeD";
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Διαδραστική τρισδιάστατη αναπαράσταση");
  const surface = add("div", "nl-gps-3d-canvas", element);
  const tools = add("div", "nl-gps-3d-tools", element);
  tools.setAttribute("role","group");
  tools.setAttribute("aria-label","Περιστροφή και μέγεθος 3D");
  for (const [label, text, command] of [
    ["Περιστροφή αριστερά", "←", "rotate y -15"],
    ["Περιστροφή δεξιά", "→", "rotate y 15"],
    ["Περιστροφή επάνω", "↑", "rotate x 15"],
    ["Περιστροφή κάτω", "↓", "rotate x -15"]
  ]) {
    const control = add("button", "nl-quiz-button secondary", tools);
    control.type = "button";
    control.textContent = text;
    control.setAttribute("aria-label",label);
    control.title = label;
    control.addEventListener("click", () => {
      if (!cameraReady) return;
      markPersonalCamera();
      scriptChecked(command + ";");
      settleNumbers();
    });
  }
  for (const [label,text,step] of [["Σμίκρυνση","−",-.12],["Μεγέθυνση","+",.12]]) {
    const control = add("button","nl-quiz-button secondary",tools);
    control.type = "button";
    control.textContent = text;
    control.setAttribute("aria-label",label+" 3D");
    control.dataset.gpsZoom = step > 0 ? "in" : "out";
    control.title = label;
    control.addEventListener("click",() => { if (cameraReady) fitZoom(Math.exp(step),true); });
  }
  const numbers = svg("svg", { class:"nl-gps-3d-locants", "aria-hidden":"true" });
  element.append(numbers);
  const status = add("p", "nl-gps-3d-status", element);
  status.setAttribute("role", "status");
  const retry = add("button", "nl-quiz-button secondary nl-gps-3d-retry", element);
  retry.type = "button";
  retry.textContent = "Επανάληψη φόρτωσης 3D";
  retry.hidden = true;
  const hint = add("span", "nl-gps-3d-keyboard", element);
  hint.setAttribute("aria-live", "polite");
  surface.tabIndex = 0;
  surface.setAttribute("aria-label", "Τρισδιάστατο μόριο");
  const atomPick = new Map(carbonIds.map(id => {
    requireModel(row.gpsToAtoms[id]?.length === 1, "Αμφίσημο άτομο C");
    return [row.gpsToAtoms[id][0]-1,id];
  }));
  const state = {path:[], atoms:{}, direction:"neutral", locked:true, numberingVisible:true};
  let active, jmol, applet, bondIndices, loadTimer, paintFrame, numberFrame, settleTimer, disposed = false, focusIndex = null;
  let desiredMarks = null, paintedMarks = null, markResult;
  let savedCamera, viewport = "", fitAfterResize = false, cameraReady = false;
  let preferredZoom, preferredViewport, initialOrientation, personalCamera = false, exactCameraRestore = false;
  function enableCamera(ready) {
    cameraReady = ready;
    for (const control of tools.children) control.disabled = !ready;
  }
  enableCamera(false);
  const atomSet = indices => selectionSet(indices,row.atoms.length,"({","})");
  const bondSet = indices => selectionSet(indices,row.bonds.length,"[{","}]");

  function scriptChecked(script) {
    jmol.scriptWait(applet, script);
    const error = jmol.getPropertyAsString(applet, "errorMessage");
    requireModel(!error || error === "null", error);
  }
  function camera() {
    if (savedCamera || !bondIndices) return savedCamera;
    const orientation = property(jmol,applet,"orientationInfo");
    const { quaternion, zoom, transXPercent, transYPercent, centerPt, modelRadius } = orientation ?? {};
    if (quaternion?.length !== 4 || centerPt?.length !== 3 ||
        ![...quaternion,zoom,transXPercent,transYPercent,...centerPt,modelRadius].every(Number.isFinite)) return null;
    return { quaternion, zoom, transXPercent, transYPercent, centerPt, modelRadius, viewport, preferredZoom, preferredViewport, personalCamera };
  }
  function restoreCamera() {
    if (!savedCamera || !viewport) return false;
    const { quaternion, zoom, transXPercent, transYPercent, centerPt, modelRadius, viewport:previous } = savedCamera;
    scriptChecked(`moveto 0 quaternion {${quaternion.join(" ")}} ${zoom} ${transXPercent} ${transYPercent} {${centerPt.join(" ")}} ${modelRadius};`);
    preferredZoom = savedCamera.preferredZoom;
    preferredViewport = savedCamera.preferredViewport;
    personalCamera = Boolean(savedCamera.personalCamera);
    const [oldWidth,oldHeight] = previous.split("x").map(Number);
    if (exactCameraRestore && (!preferredViewport || oldWidth >= preferredViewport[0] && oldHeight >= preferredViewport[1])) {
      preferredZoom = zoom;
      preferredViewport = [oldWidth,oldHeight];
    }
    initialOrientation = [quaternion,transXPercent,transYPercent];
    savedCamera = null;
    fitAfterResize = !exactCameraRestore && viewport !== previous;
    exactCameraRestore = false;
    return true;
  }
  let visiblePath = "";
  let pointer = null, suppressPickUntil = 0;
  let canvasSize = "", antialias, scaleX = 1, scaleY = 1;
  let resolution;
  let zoomFrame = 0, zoomDelta = 0, pinchDistance = 0, pinching = false;
  const resizeObserver = new ResizeObserver(resize);
  function watchResolution() {
    resolution?.removeEventListener("change",watchResolution);
    resolution = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    resolution.addEventListener("change",watchResolution,{once:true});
    resize();
  }
  function resize() {
    const width = surface.clientWidth, height = surface.clientHeight;
    const wrapper = document.getElementById(name + "_appletinfotablediv");
    if (!applet || !element.isConnected || !width || !height || !wrapper) return;
    const calibrated = applet.nlGpsCalibrated === true;
    // Bound the software renderer's pixel count, including two concurrent views.
    const requested = calibrated ? Math.max(1,Math.min(devicePixelRatio,2,Math.sqrt(1000000/(width*height)))) : 1;
    const bufferWidth = Math.round(width*requested), bufferHeight = Math.round(height*requested);
    const dimensions = width+"x"+height;
    const size = dimensions+":"+bufferWidth+"x"+bufferHeight;
    if (canvasSize === size) {
      if (bondIndices && !cameraReady) settleNumbers();
      return;
    }
    fitAfterResize ||= Boolean(viewport && viewport !== dimensions);
    viewport = dimensions;
    canvasSize = size;
    scaleX = bufferWidth/width;
    scaleY = bufferHeight/height;
    wrapper.style.transformOrigin = "0 0";
    wrapper.style.transform = `scale(${1/scaleX},${1/scaleY})`;
    jmol.resizeApplet(applet, [bufferWidth,bufferHeight]);
    const smooth = requested < 1.35;
    if (bondIndices && antialias !== smooth) {
      antialias = smooth;
      jmol.script(applet, "set antialiasDisplay "+smooth+";");
    }
    element.dataset.gpsRaster = bufferWidth+"x"+bufferHeight;
    settleNumbers();
  }
  function calibrateInput(instance) {
    if (typeof instance._processEvent !== "function" || typeof instance._processGesture !== "function") return;
    const nativeEvent = instance._processEvent, nativeGesture = instance._processGesture;
    const inBuffer = ([x,y,...rest]) => [Math.round(x*scaleX), Math.round(y*scaleY), ...rest];
    instance._processEvent = function(type,point) {
      // JSmol's wheel event carries a signed step, not a cursor position.
      if (cameraReady) return nativeEvent.call(this,type,type === 507 ? point : inBuffer(point));
    };
    instance._processGesture = function(touches) {
      if (cameraReady) return nativeGesture.call(this,touches.map(history => history.map(inBuffer)));
    };
    instance.nlGpsCalibrated = true;
  }
  const finish = message => {
    element.setAttribute("aria-busy","false");
    status.textContent = message;
    status.hidden = !message;
    requestLayout?.();
  };
  function fail(error) {
    if (disposed) return;
    access.delete(name);
    if (loadTimer) clearTimeout(loadTimer);
    finish("Το τρισδιάστατο μοντέλο δεν επαληθεύτηκε.");
    surface.hidden = true;
    retry.hidden = false;
    bondIndices = null;
    enableCamera(false);
    element.dataset.gpsModelState = "unavailable";
    if (error) {
      element.dataset.gpsModelError = String(error.message || error);
      console.warn("GPS 3D", element.dataset.gpsModelError);
    }
  }
  function releaseApplet() {
    access.delete(name);
    resizeObserver.disconnect();
    resolution?.removeEventListener("change",watchResolution);
    resolution = undefined;
    clearTimeout(loadTimer);
    clearTimeout(settleTimer);
    settleTimer = 0;
    cancelAnimationFrame(paintFrame);
    cancelAnimationFrame(numberFrame);
    cancelAnimationFrame(zoomFrame);
    paintFrame = numberFrame = zoomFrame = zoomDelta = pinchDistance = 0;
    pinching = false;
    if (applet) retireApplet(jmol,name,applet);
    applet = null;
    bondIndices = null;
    canvasSize = viewport = "";
    enableCamera(false);
    fitAfterResize = false;
    antialias = undefined;
    visiblePath = "";
  }
  function schedulePaint() {
    if (disposed || !bondIndices || paintFrame) return;
    paintFrame = requestAnimationFrame(() => { paintFrame = 0; paint(); });
  }
  function scheduleNumbers() {
    if (disposed || !bondIndices || numberFrame) return;
    numberFrame = requestAnimationFrame(() => { numberFrame = 0; paintNumbers(); });
  }
  function settleNumbers(fit = false) {
    fitAfterResize ||= fit === true;
    scheduleNumbers();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = 0;
      if (bondIndices) {
        try {
          if (savedCamera) {
            if (!surface.clientWidth || !surface.clientHeight || !restoreCamera()) return;
            if (fitAfterResize) fitZoom();
          } else if (!cameraReady) {
            if (!surface.clientWidth || !surface.clientHeight) return;
            fitZoom(1.18);
          } else if (fitAfterResize) fitZoom();
          if (!cameraReady) showLoadedModel();
        } catch (error) { fail(error); }
      }
      fitAfterResize = false;
      scheduleNumbers();
    },90);
  }
  function projectedAtoms() {
    const xs = jmol.evaluateVar(applet,"{*}.sx.all"), ys = jmol.evaluateVar(applet,"{*}.sy.all");
    if (!Array.isArray(xs) || !Array.isArray(ys) || xs.length !== row.atoms.length || ys.length !== xs.length) return null;
    const points = xs.map((x,index) => ({x:x/scaleX, y:surface.clientHeight-ys[index]/scaleY}));
    const scale = Math.max(...row.bonds.map(([,a,b]) => {
      const start = points[a-1], end = points[b-1];
      const xyz = row.atoms[a-1], other = row.atoms[b-1];
      return Math.hypot(start.x-end.x,start.y-end.y) / Math.hypot(xyz[2]-other[2],xyz[3]-other[3],xyz[4]-other[4]);
    }));
    return points.map((point,index) => ({ ...point, radius: Math.max(6,scale*(row.atoms[index][1] === "H" ? .29 : .44)) }));
  }
  function zoomBounds() {
    const width=surface.clientWidth, height=surface.clientHeight;
    if (!applet || !width || !height) return;
    const current=property(jmol,applet,"orientationInfo")?.zoom;
    const points=projectedAtoms();
    if (!Number.isFinite(current) || !points?.length) return;
    const inset=Math.min(23,height*.15);
    const centerX=width/2, centerY=height/2;
    const surfaceBox=surface.getBoundingClientRect(), toolbar=tools.getBoundingClientRect();
    let limit=5;
    for (const {x,y,radius} of points) {
      const top = x+2*radius > toolbar.left-surfaceBox.left ?
        Math.max(inset,toolbar.bottom-surfaceBox.top+4) : inset;
      limit=Math.min(limit,
        (centerX-inset)/Math.max(1,Math.abs(x-centerX)+radius),
        (centerY-top)/Math.max(1,centerY-y+radius),
        (centerY-inset)/Math.max(1,y-centerY+radius));
    }
    const x = Math.max(...points.map(p=>p.x+p.radius))-Math.min(...points.map(p=>p.x-p.radius));
    const y = Math.max(...points.map(p=>p.y+p.radius))-Math.min(...points.map(p=>p.y-p.radius));
    return { current, cap:Math.max(25,Math.min(260,current*limit)), span:Math.max(x,y) };
  }
  function applyZoom(current, next) {
    if (Math.abs(current-next)>.05) {
      scriptChecked("zoom "+next.toFixed(2)+";");
      scheduleNumbers();
    }
  }
  function noteCameraMovement() {
    if (personalCamera || !cameraReady || savedCamera || !initialOrientation) return;
    const pose = camera();
    if (!pose) return;
    const [quaternion,x,y] = initialOrientation;
    if (Math.abs(pose.transXPercent-x) > .05 || Math.abs(pose.transYPercent-y) > .05 ||
        pose.quaternion.some((value,i)=>Math.abs(value-quaternion[i])>1e-4)) {
      personalCamera = true;
      rememberPreferredZoom(pose.zoom);
    }
  }
  function markPersonalCamera() {
    personalCamera = true;
    if (preferredZoom === undefined) {
      const current = camera()?.zoom;
      if (Number.isFinite(current)) rememberPreferredZoom(current);
    }
  }
  function rememberPreferredZoom(value) {
    preferredZoom = value;
    preferredViewport = [surface.clientWidth,surface.clientHeight];
  }
  function fitZoom(multiplier = 1, manual = false) {
    noteCameraMovement();
    const bounds = zoomBounds();
    if (!bounds) return;
    const {current,cap} = bounds;
    if (manual) {
      personalCamera = true;
      rememberPreferredZoom(Math.max(25,Math.min(cap,current*multiplier)));
    }
    // A small viewport can temporarily constrain the projection.
    // Restore the preferred zoom when its original space is available.
    const restoredViewport = preferredViewport && surface.clientWidth >= preferredViewport[0] &&
      surface.clientHeight >= preferredViewport[1];
    const requested = preferredZoom ?? current*multiplier;
    applyZoom(current,restoredViewport ? preferredZoom : Math.max(25,Math.min(cap,requested)));
  }
  function renderedOpticalGeometry() {
    const canvas = surface.querySelector("canvas");
    if (!canvas?.width || !canvas.height) return null;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const {width,height} = canvas;
    const rgba = context.getImageData(0,0,width,height).data;
    let left = width, top = height, right = 0, bottom = 0;
    for (let y=0;y<height;y++) {
      for (let x=0;x<width;x++) {
        const i = 4*(y*width+x);
        if (rgba[i+3] > 100 && Math.min(rgba[i],rgba[i+1],rgba[i+2]) < 224) {
          left = Math.min(left,x);
          right = Math.max(right,x);
          top = Math.min(top,y);
          bottom = Math.max(bottom,y);
        }
      }
    }
    if (left>=right || top>=bottom) return null;
    const w=surface.clientWidth, h=surface.clientHeight;
    left *= w/width; right *= w/width;
    top *= h/height; bottom *= h/height;
    const span = Math.max(right-left,bottom-top);
    const toolbar = tools.getBoundingClientRect(), canvasFrame = surface.getBoundingClientRect();
    const inset = Math.min(20,h*.14), xc = w/2, yc = h/2;
    const headroom = right > toolbar.left-canvasFrame.left ?
      Math.max(inset,toolbar.bottom-canvasFrame.top+5) : inset;
    const maximumFactor = Math.min((xc-inset)/Math.max(1,xc-left),(xc-inset)/Math.max(1,right-xc),
      (yc-headroom)/Math.max(1,yc-top),(yc-inset)/Math.max(1,bottom-yc));
    const current = property(jmol,applet,"orientationInfo")?.zoom;
    if (!Number.isFinite(current) || !current || !(maximumFactor > 0)) return null;
    return { span,current,cap:Math.max(25,Math.min(260,current*maximumFactor)) };
  }
  function paintNumbers() {
    if (!element.isConnected || disposed || !bondIndices) return;
    const width = surface.clientWidth, height = surface.clientHeight;
    const path = state.numberingVisible ? state.path : [];
    // Review tabs can temporarily hide both canvases while a paint is queued.
    // Keep their SVG until the containing pane has measurable dimensions again.
    if (path.length && (!width || !height)) return;
    numbers.replaceChildren();
    element.removeAttribute("data-gps-unplaced-number");
    function finishNumbers() {
      const current = [...numbers.children].map(label => label.dataset.gpsNumberAtom).join(":");
      if (current === visiblePath) return;
      visiblePath = current;
      requestLayout?.();
    }
    if (!path.length) { finishNumbers(); return; }
    const points = projectedAtoms();
    if (!points) {
      element.dataset.gpsUnplacedNumber = "";
      finishNumbers();
      return;
    }
    numbers.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const segments = row.bonds.map(([,a,b]) => [points[a-1],points[b-1]]);
    const font = Number(getComputedStyle(element).getPropertyValue("--nl-gps-3d-locant-size")) || 16;
    const drawing = surface.getBoundingClientRect();
    const controls = tools.getBoundingClientRect();
    const toolbar = { left:controls.left-drawing.left, right:controls.right-drawing.left,
      top:controls.top-drawing.top, bottom:controls.bottom-drawing.top };
    const occupied = [];
    for (const [index,id] of path.entries()) {
      const anchor = points[row.gpsToAtoms[id][0]-1];
      const value = String(index+1);
      const radius = Math.max(font*.57,font*.33*value.length+3);
      let box;
      for (let distance = radius+anchor.radius+4; distance <= Math.hypot(width,height) && !box; distance += 6) {
        for (let octant = 0; octant < 16; octant++) {
          const angle = -Math.PI/4 + (octant%2 ? 1 : -1)*Math.ceil(octant/2)*Math.PI/8;
          const x = anchor.x+Math.cos(angle)*distance, y = anchor.y+Math.sin(angle)*distance;
          if (x < radius+3 || y < radius+3 || x > width-radius-3 || y > height-radius-3) continue;
          if (points.some(p => Math.hypot(x-p.x,y-p.y) < radius+p.radius+1) ||
              occupied.some(p => Math.hypot(x-p.x,y-p.y) < radius+p.radius+2) ||
              (y-radius < toolbar.bottom && y+radius > toolbar.top && x+radius > toolbar.left && x-radius < toolbar.right) ||
              segments.some(([a,b]) => segmentDistance(x,y,a,b) < radius+2)) continue;
          box={x,y,radius};
          break;
        }
      }
      if (!box) { element.dataset.gpsUnplacedNumber = ""; continue; }
      occupied.push(box);
      const ink = paintedMarks?.locants.includes(id) ? accent.label : assessmentInk(state.direction);
      const length = Math.hypot(box.x-anchor.x,box.y-anchor.y);
      const x1 = Math.min(width,Math.max(0,anchor.x+(box.x-anchor.x)*anchor.radius/length));
      const y1 = Math.min(height,Math.max(0,anchor.y+(box.y-anchor.y)*anchor.radius/length));
      const label = svg("g", { "data-gps-number":index+1, "data-gps-number-atom":id });
      label.append(svg("line", { x1,y1,x2:box.x,y2:box.y,stroke:ink,"stroke-opacity":.7 }),
        svg("circle", { cx:box.x,cy:box.y,r:radius,fill:"white",stroke:ink }));
      const text = svg("text", { x:box.x,y:box.y,fill:ink,"text-anchor":"middle","dominant-baseline":"central",
        "font-size":font,"font-weight":700 });
      text.textContent = value;
      label.append(text);
      numbers.append(label);
    }
    finishNumbers();
  }
  function paint() {
    if (!element.isConnected || disposed || !bondIndices) return;
    const base = ["select all", "color atoms CPK", "spacefill 23%", "wireframe 0.13", "color bonds none", "halos off"];
    const atomIndices = id => row.gpsToAtoms[id].map(index => index - 1);
    for (const id of state.path) {
      const tone = state.atoms[id] === "neutral" ? state.direction : state.atoms[id];
      base.push("select " + atomSet(atomIndices(id)), "color atoms " + jmolInk(assessmentInk(tone)), "spacefill 27%");
    }
    if (focusIndex !== null) {
      base.push("select " + atomSet(atomIndices(carbonIds[focusIndex])), "halos on",
        "color halos " + jmolInk(assessmentInk("neutral")));
    }
    const marks = desiredMarks;
    let success = false;
    try {
      const commands = [...base];
      if (marks?.bonds.length) {
        commands.push("select " + bondSet(marks.bonds.map(id => bondIndices.get(id))), "color bonds " + accent.atom);
      }
      if (marks?.atoms.length) {
        commands.push("select " + atomSet(marks.atoms.map(id => id-1)), "halos on", "color halos " + accent.atom);
      }
      scriptChecked(commands.join(";") + ";select all;");
      paintedMarks = marks;
      success = true;
    } catch (error) {
      paintedMarks = desiredMarks = null;
      try { scriptChecked(base.join(";") + ";select all;"); }
      catch (recovery) { console.warn("GPS 3D", recovery.message); }
      console.warn("GPS 3D", error.message);
    }
    markResult?.(success);
    markResult = null;
    settleNumbers();
  }
  function select(index) {
    if (disposed || state.locked || !cameraReady || !element.isConnected) return;
    const id = atomPick.get(index);
    if (id !== undefined) accessor?.(id);
  }
  function showLoadedModel() {
    enableCamera(true);
    const pose = camera();
    if (pose) initialOrientation = [pose.quaternion,pose.transXPercent,pose.transYPercent];
    element.dataset.gpsModelState = "verified";
    finish("");
    schedulePaint();
  }
  function loadFinished() {
    if (disposed || !active || bondIndices) return;
    try {
      bondIndices = verifiedView(jmol, applet, row);
      clearTimeout(loadTimer);
      canvasSize = "";
      // Number layout can change the review header and the available canvas.
      // Fit the initial camera once the CSS surface has settled.
      watchResolution();
      settleNumbers();
    } catch (error) { fail(error); }
  }
  surface.addEventListener("pointerdown", event => {
    if (!cameraReady) return;
    if (pointer && pointer[0] !== event.pointerId) { suppressPickUntil = Infinity; return; }
    if (event.button !== 0) return;
    pointer = [event.pointerId,event.clientX,event.clientY];
    suppressPickUntil = 0;
  }, true);
  surface.addEventListener("pointercancel", () => { pointer = null; }, true);
  surface.addEventListener("pointerup", event => {
    const held = pointer;
    pointer = null;
    if (state.locked || !bondIndices || held?.[0] !== event.pointerId || performance.now() < suppressPickUntil ||
        Math.hypot(event.clientX-held[1],event.clientY-held[2]) > 6) return;
    const bounds = surface.getBoundingClientRect();
    const points = projectedAtoms();
    if (!points) return;
    const x = event.clientX-bounds.left, y = event.clientY-bounds.top;
    const positions = points.map((point,index) => ({ index, distance:Math.hypot(x-point.x,y-point.y) }));
    positions.sort((a,b) => a.distance-b.distance);
    const target = positions[0];
    if (target.distance <= Math.max(points[target.index].radius,event.pointerType === "touch" ? 17 : 12)) select(target.index);
  }, true);
  surface.addEventListener("pointermove", event => {
    if (pointer?.[0] === event.pointerId && Math.hypot(event.clientX-pointer[1],event.clientY-pointer[2]) > 6) {
      markPersonalCamera();
      suppressPickUntil = performance.now() + 350;
    }
    if (event.buttons) scheduleNumbers();
  }, true);
  function zoomBy(logRatio) {
    markPersonalCamera();
    zoomDelta += logRatio;
    if (zoomFrame) return;
    zoomFrame = requestAnimationFrame(() => {
      zoomFrame = 0;
      const delta = Math.min(.32,Math.max(-.32,zoomDelta));
      zoomDelta = 0;
      fitZoom(Math.exp(delta),true);
      settleNumbers();
    });
  }
  surface.addEventListener("wheel", event => {
    if (!cameraReady || !event.deltaY) return;
    event.preventDefault();
    event.stopPropagation();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientHeight : 1;
    zoomBy(-.002*event.deltaY*units);
  },{capture:true,passive:false});
  function touchDistance(touches) {
    return touches.length === 2 ?
      Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY) : 0;
  }
  surface.addEventListener("touchstart",event => {
    pinchDistance = touchDistance(event.targetTouches);
    pinching = false;
  },{capture:true,passive:true});
  surface.addEventListener("touchmove",event => {
    const distance = touchDistance(event.targetTouches);
    if (!cameraReady || !distance || !pinchDistance) return;
    const change = Math.log(distance/pinchDistance);
    if (!pinching && Math.abs(change)<.012) return;
    pinchDistance = distance;
    pinching = true;
    event.preventDefault();
    event.stopPropagation();
    suppressPickUntil = Infinity;
    zoomBy(change);
  },{capture:true,passive:false});
  for (const type of ["touchend","touchcancel"]) surface.addEventListener(type,event => {
    if (event.targetTouches.length < 2) {
      pinchDistance = 0;
      pinching = false;
    }
  },{capture:true,passive:true});
  for (const type of ["pointerup","touchmove","touchend"]) {
    surface.addEventListener(type, settleNumbers, { capture:true, passive:true });
  }
  surface.addEventListener("keydown", event => {
    if (event.key.startsWith("Arrow") && !state.locked && cameraReady) {
      event.preventDefault();
      event.stopPropagation();
      const direction = ["ArrowRight","ArrowDown"].includes(event.key) ? 1 : -1;
      focusIndex = ((focusIndex ?? (direction > 0 ? -1 : 0)) + direction + carbonIds.length) % carbonIds.length;
      hint.textContent = "Άτομο C " + carbonIds[focusIndex];
      schedulePaint();
    } else if (focusIndex !== null && ["Enter"," "].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      select(row.gpsToAtoms[carbonIds[focusIndex]][0] - 1);
    }
  }, true);
  surface.addEventListener("focusout", () => { focusIndex = null; schedulePaint(); });
  const preventModelReplacement = event => { event.preventDefault(); event.stopPropagation(); };
  for (const type of ["dragover", "drop", "contextmenu"]) surface.addEventListener(type, preventModelReplacement, true);
  function start() {
    if (active || disposed) return;
    active = true;
    name = "nlGps3D" + ++serial;
    const generation = name;
    access.set(name,{loaded:() => setTimeout(() => { if (name === generation) loadFinished(); },0)});
    retry.hidden = true;
    surface.hidden = false;
    status.hidden = false;
    status.textContent = "Φόρτωση τρισδιάστατου μοντέλου";
    element.setAttribute("aria-busy","true");
    element.dataset.gpsModelState = "loading";
    loadTimer = setTimeout(() => fail(Error('JSmol load timeout')), 15000);
    Promise.all([jsmol(), source3D(row)]).then(([api, sdf]) => {
      if (disposed || name !== generation || !access.has(name)) return;
      requireModel(!sdf.split(/\r?\n/u).some(line => /^\s*end\s+["']/iu.test(line)), "Μη αποδεκτό περιεχόμενο SDF");
      jmol = api;
      surface.innerHTML = api.getAppletHtml(name, {
        use:"HTML5", width:"100%", height:"100%", color:"white",
        j2sPath:new URL("j2s",runtime).href, serverURL:"",
        disableJ2SLoadMonitor:true, disableInitialConsole:true,
        loadStructCallback:"NameleculeGPS3DModelReady",
        readyFunction:instance => {
          if (disposed || name !== generation || !access.has(name)) {
            // JSmol still uses the viewer and advances its startup queue after this callback.
            setTimeout(() => {
              if (window[generation] === instance ||
                  Object.values(api._applets || {}).includes(instance)) retireApplet(api,generation,instance);
            }, 0);
            return;
          }
          applet = instance;
          calibrateInput(instance);
          const text = sdf.endsWith("\n") ? sdf : sdf + "\n";
          api.script(applet,'frank off;load data "model.sdf"\n' + text +
            'end "model.sdf"; select all; set zoomLarge false; zoom 110; spacefill 23%; wireframe 0.13;');
        }
      });
      applet = window[generation] || applet;
      resizeObserver.observe(surface);
    }).catch(error => { if (name === generation) fail(error); });
  }
  retry.addEventListener("click", () => {
    releaseApplet();
    surface.replaceChildren();
    active = false;
    start();
  });
  const view = {
    element, start,
    update(next) {
      Object.assign(state,next);
      surface.setAttribute("aria-label", state.locked ? "Τρισδιάστατο μόριο με δυνατότητα περιστροφής" :
        "Τρισδιάστατο μόριο. Βέλη για επιλογή ατόμου C και Enter για προσθήκη.");
      schedulePaint();
    },
    setMarks(target = null) {
      markResult?.(false);
      markResult = null;
      desiredMarks = null;
      if (target) try {
        desiredMarks = {
          atoms:invariantTargets(target.atoms,row.gpsToAtoms),
          bonds:invariantTargets(target.bonds,row.gpsToBonds),
          locants:target.kind.endsWith("-locants") ? target.atoms : []
        };
      } catch { schedulePaint(); return Promise.resolve(false); }
      if (!bondIndices || !element.isConnected || disposed) return Promise.resolve(!target);
      return new Promise(resolve => {
        markResult = resolve;
        schedulePaint();
      });
    },
    camera,
    opticalSize() {
      if (!cameraReady || settleTimer || !element.checkVisibility({opacityProperty:true,visibilityProperty:true})) return null;
      noteCameraMovement();
      const bounds = renderedOpticalGeometry();
      return bounds && { span:bounds.span,maximum:bounds.span*bounds.cap/bounds.current,personal:personalCamera };
    },
    seedOpticalSize(span) {
      noteCameraMovement();
      if (personalCamera) return;
      const bounds = renderedOpticalGeometry();
      if (!bounds?.span) return;
      rememberPreferredZoom(Math.max(25,Math.min(bounds.cap,bounds.current*span/bounds.span)));
      applyZoom(bounds.current,preferredZoom);
    },
    rememberCamera(value, exact = false) {
      savedCamera = value;
      exactCameraRestore = exact;
      if (value && cameraReady) {
        resize();
        // A visible canvas must accept a new user command with the restored
        // pose already applied, rather than have a pending timer overwrite it.
        if (surface.clientWidth && surface.clientHeight) restoreCamera();
        settleNumbers();
      }
    },
    path() { return state.path; },
    ownsFocus() { return element.contains(document.activeElement); },
    focusCarbon(id) {
      if (state.locked || !carbonIds.includes(id)) return;
      surface.focus({preventScroll:true});
      focusIndex = carbonIds.indexOf(id);
      schedulePaint();
    },
    ready() { return cameraReady; },
    hasVisiblePath(path) { return state.numberingVisible && !element.hasAttribute("data-gps-unplaced-number") && visiblePath === path.join(":"); },
    destroy() {
      markResult?.(false);
      markResult = null;
      disposed = true;
      releaseApplet();
      element.remove();
    }
  };
  holderViews.set(element,view);
  return view;
}
