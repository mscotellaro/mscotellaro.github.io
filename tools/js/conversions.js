// Fabric weight, yarn count and container loading. Pure functions: no DOM, no fetch, no rounding.
// Invalid input throws an Error with a message that can be shown to the visitor.

// Exact definitions: 1 lb = 453.59237 g, 1 yd = 0.9144 m, 1 in = 2.54 cm.
const G_PER_LB = 453.59237;
const M_PER_YD = 0.9144;
const CM_PER_IN = 2.54;

const GSM_PER_OZYD2 = G_PER_LB / 16 / (M_PER_YD * M_PER_YD);
// Ne counts hanks of 840 yd per lb, so tex x Ne is constant.
const TEX_TIMES_NE = (1000 * G_PER_LB) / (840 * M_PER_YD);

const EPS = 1e-9;
const floor = (n) => Math.floor(n + EPS);

const toTex = {
  ne: (v) => TEX_TIMES_NE / v,
  nm: (v) => 1000 / v,
  tex: (v) => v,
  dtex: (v) => v / 10,
  den: (v) => v / 9,
};

function toNumber(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" && v.trim() === "") return null;
  return Number(v);
}

function positive(v, label) {
  const n = toNumber(v);
  if (n === null) throw new Error(`Enter ${label}.`);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Enter ${label} as a number greater than zero.`);
  return n;
}

function optionalPositive(v, label) {
  return toNumber(v) === null ? null : positive(v, label);
}

function positiveInteger(v, label) {
  const n = positive(v, label);
  if (!Number.isInteger(n)) throw new Error(`Enter ${label} as a whole number, 1 or more.`);
  return n;
}

export function convertFabricWeight({ value, unit, width, widthUnit = "cm" }) {
  if (unit !== "gsm" && unit !== "ozyd2") throw new Error("Choose the unit of the fabric weight.");
  const weight = positive(value, "the fabric weight");
  const gsm = unit === "gsm" ? weight : weight * GSM_PER_OZYD2;

  const w = optionalPositive(width, "the fabric width");
  if (w !== null && widthUnit !== "cm" && widthUnit !== "in") throw new Error("Choose the unit of the fabric width.");
  const widthM = w === null ? null : (widthUnit === "in" ? w * CM_PER_IN : w) / 100;
  const gPerLinearMetre = widthM === null ? null : gsm * widthM;

  return {
    gsm,
    ozyd2: gsm / GSM_PER_OZYD2,
    gPerLinearMetre,
    metresPerKg: gPerLinearMetre === null ? null : 1000 / gPerLinearMetre,
  };
}

function allCounts(tex) {
  return { ne: TEX_TIMES_NE / tex, nm: 1000 / tex, tex, dtex: tex * 10, den: tex * 9 };
}

// Mass per length adds up with the plies: tex, dtex and denier multiply, Ne and Nm divide.
export function convertYarnCount({ value, system, plies = 1 }) {
  if (!Object.hasOwn(toTex, system)) throw new Error("Choose the yarn count system.");
  const count = positive(value, "the yarn count");
  const n = positiveInteger(plies, "the number of plies");
  const tex = toTex[system](count);
  return { plies: n, single: allCounts(tex), resultant: allCounts(tex * n) };
}

// Most rectangles a x b on a floor L x W, split into two blocks with the carton turned in the second one.
// Both ways of splitting the floor are tried, along its length and along its width.
function bestLayer(L, W, a, b) {
  let best = 0;
  const alongLength = floor(L / a);
  for (let n = 0; n <= alongLength; n++) {
    best = Math.max(best, n * floor(W / b) + floor((L - n * a) / b) * floor(W / a));
  }
  const acrossWidth = floor(W / b);
  for (let n = 0; n <= acrossWidth; n++) {
    best = Math.max(best, n * floor(L / a) + floor((W - n * b) / a) * floor(L / b));
  }
  return best;
}

// Carton in cm and kg, container in mm and kg (shape of data/containers.json).
// Cartons stay upright and turn only on the floor. A carton that does not fit gives zero, not an error.
export function loadContainer({ carton, container, freePct = 0 }) {
  const l = positive(carton.l, "the carton length") * 10;
  const w = positive(carton.w, "the carton width") * 10;
  const h = positive(carton.h, "the carton height") * 10;
  const piecesPerCarton = positiveInteger(carton.pieces, "the pieces per carton");
  const cartonKg = optionalPositive(carton.grossKg, "the gross weight per carton");

  const free = toNumber(freePct) ?? 0;
  if (!Number.isFinite(free) || free < 0 || free >= 100) throw new Error("Enter the space kept free as a percentage from 0 to 99.");

  const inside = container.internal_mm;
  const L = positive(inside.l, `the inside length of the ${container.label} container`);
  const W = positive(inside.w, `the inside width of the ${container.label} container`);
  const H = positive(inside.h, `the inside height of the ${container.label} container`);
  const payload = positive(container.payload_kg, `the payload of the ${container.label} container`);

  const perLayer = bestLayer(L, W, l, w);
  const layers = floor(H / h);
  const bySpace = floor(perLayer * layers * (1 - free / 100));
  const byWeight = cartonKg === null ? Infinity : floor(payload / cartonKg);
  const cartons = Math.min(bySpace, byWeight);
  const cbmPerCarton = (l * w * h) / 1e9;

  return {
    cartons,
    pieces: cartons * piecesPerCarton,
    limitedBy: byWeight < bySpace ? "weight" : "space",
    perLayer,
    layers,
    grossKg: cartonKg === null ? null : cartons * cartonKg,
    cartonsM3: cartons * cbmPerCarton,
    cbmPerCarton,
  };
}
