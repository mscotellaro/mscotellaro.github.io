// Page code for tools/conversions.html: three independent blocks, each reads its own form and renders its own result.
// The calculations live in conversions.js (pure, reusable). Data: ../data/containers.json, used by the third block only.

import { convertFabricWeight, convertYarnCount, loadContainer } from "./conversions.js";

const CONTAINERS_URL = new URL("../data/containers.json", import.meta.url);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SYSTEMS = [
  ["ne", "Cotton count, Ne"],
  ["nm", "Metric count, Nm"],
  ["tex", "Tex"],
  ["dtex", "Dtex"],
  ["den", "Denier"],
];
const INSIDE = [
  ["l", "Length, mm"],
  ["w", "Width, mm"],
  ["h", "Height, mm"],
  ["payload", "Payload, kg"],
];
const MAX_PIECES = 9999999; // the landed cost page accepts up to 7 digits

const $ = (id) => document.getElementById(id);

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "className") node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return node;
}

function link(text, url) {
  return el("a", { href: url, target: "_blank", rel: "noopener", text });
}

function longDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

const whole = (n) => n.toLocaleString("en-GB", { maximumFractionDigits: 0 });

function fmt(n) {
  if (n < 1) return n.toLocaleString("en-GB", { maximumSignificantDigits: 3 });
  return n.toLocaleString("en-GB", { maximumFractionDigits: n >= 100 ? 1 : 2 });
}

// A number field with unreadable text reports an empty value: pass the text on as invalid, not as missing.
function read(id) {
  const input = $(id);
  return input.validity.badInput ? "invalid" : input.value.trim();
}

function table(head, rows) {
  const t = el("table", { className: "result-table" });
  t.append(el("thead", {}, el("tr", {}, head.map((h, i) => el("th", { scope: "col", className: i ? "num" : null, text: h })))));
  t.append(el("tbody", {}, rows));
  return el("div", { className: "table-scroll" }, t);
}

function row(label, cells) {
  return el("tr", {}, [el("th", { scope: "row", text: label }), ...cells]);
}

function num(text, sub) {
  return el("td", { className: "num" }, [text, sub ? el("span", { className: "sub", text: sub }) : null]);
}

// Runs one block: a wrong field shows its message here and leaves the other blocks alone.
function render(outId, build) {
  const out = $(outId);
  try {
    out.replaceChildren(...build());
  } catch (err) {
    out.replaceChildren(el("p", { className: "tool-error", text: err.message }));
  }
}

function renderFabric() {
  render("fw-result", () => {
    const r = convertFabricWeight({
      value: read("fw-value"),
      unit: $("fw-unit").value,
      width: read("fw-width"),
      widthUnit: $("fw-width-unit").value,
    });
    const rows = [
      row("Grams per square metre", [num(`${fmt(r.gsm)} gsm`)]),
      row("Ounces per square yard", [num(`${fmt(r.ozyd2)} oz/yd\u00b2`)]),
    ];
    if (r.gPerLinearMetre === null) {
      return [
        table(["Fabric weight", "Result"], rows),
        el("p", { className: "tool-small", text: "Enter the width to see the weight per running metre and the metres per kg." }),
      ];
    }
    rows.push(row("Weight per running metre", [num(`${fmt(r.gPerLinearMetre)} g`)]));
    rows.push(row("Metres per kg", [num(`${fmt(r.metresPerKg)} m`)]));
    return [table(["Fabric weight", "Result"], rows)];
  });
}

function renderYarn() {
  render("yc-result", () => {
    const r = convertYarnCount({ value: read("yc-value"), system: $("yc-system").value, plies: read("yc-plies") });
    const plied = r.plies > 1;
    const head = ["System", "Single yarn"];
    if (plied) head.push(`${r.plies} plies together`);
    const rows = SYSTEMS.map(([id, label]) => row(label, [num(fmt(r.single[id])), plied ? num(fmt(r.resultant[id])) : null]));
    const out = [table(head, rows)];
    if (plied) out.push(el("p", { className: "tool-small", text: "Nominal count, before any change in length from twisting." }));
    return out;
  });
}

// The containers as they stand in the fields, so the visitor's own measures replace the published ones.
function readContainers(data) {
  return data.containers.map((c) => ({
    id: c.id,
    label: c.label,
    internal_mm: { l: read(`cl-${c.id}-l`), w: read(`cl-${c.id}-w`), h: read(`cl-${c.id}-h`) },
    payload_kg: read(`cl-${c.id}-payload`),
  }));
}

function limitText(r) {
  if (r.perLayer === 0 || r.layers === 0) return "Does not fit";
  return r.limitedBy === "weight" ? "Weight" : "Space";
}

function renderContainers(data) {
  render("cl-result", () => {
    const carton = { l: read("cl-l"), w: read("cl-w"), h: read("cl-h"), grossKg: read("cl-kg"), pieces: read("cl-pieces") };
    const containers = readContainers(data);
    const res = containers.map((container) => ({ container, r: loadContainer({ carton, container, freePct: read("cl-free") }) }));
    const noWeight = res[0].r.grossKg === null;

    const rows = [
      row("Cartons", res.map(({ r }) => num(whole(r.cartons), r.cartons > 0 && r.cartons === r.perLayer * r.layers ? `${whole(r.perLayer)} per layer, ${whole(r.layers)} ${r.layers === 1 ? "layer" : "layers"}` : null))),
      row("Pieces", res.map(({ r }) => num(whole(r.pieces)))),
      row("Limited by", res.map(({ r }) => num(limitText(r)))),
      row("Gross weight", res.map(({ r }) => num(noWeight ? "Not entered" : `${whole(r.grossKg)} kg`))),
      row("Volume of the cartons", res.map(({ r }) => num(`${fmt(r.cartonsM3)} m\u00b3`))),
    ];
    // Only a load with no free space is a theoretical maximum. loadContainer has already refused an invalid percentage.
    const freePct = Number(read("cl-free"));
    const lede =
      freePct > 0
        ? `Estimate per container with ${freePct.toLocaleString("en-GB")}% of the space kept free, whole cartons only.`
        : "Theoretical maximum per container, whole cartons only.";
    const out = [
      el("p", { className: "tool-result-lede", text: lede }),
      table(["", ...containers.map((c) => c.label)], rows),
    ];
    if (noWeight) out.push(el("p", { className: "tool-small", text: "Without the gross weight per carton, the weight limit is not checked." }));

    // The pieces travel after the # of the link: that part of an address stays in the browser.
    const usable = res.filter(({ r }) => r.pieces >= 1 && r.pieces <= MAX_PIECES);
    if (usable.length) {
      out.push(
        el(
          "ul",
          { className: "tool-list" },
          usable.map(({ container, r }) =>
            el("li", {}, [`${container.label}: `, el("a", { href: `eu-landed-cost.html#pieces=${r.pieces}`, text: `Use ${whole(r.pieces)} pieces in the landed cost calculator` })])
          )
        )
      );
    }
    return out;
  });
}

function buildContainerFields(data) {
  const src = data.sources[0];
  const box = $("cl-containers");
  for (const c of data.containers) {
    const published = { ...c.internal_mm, payload: c.payload_kg };
    const fields = INSIDE.map(([key, label]) => {
      const id = `cl-${c.id}-${key}`;
      const input = el("input", { id, type: "number", inputmode: "decimal", min: "0", step: "any" });
      input.value = String(published[key]);
      return el("div", { className: "field" }, [el("label", { for: id, text: label }), input]);
    });
    box.append(el("fieldset", { className: "field" }, [el("legend", { text: `${c.label}, published volume ${c.capacity_m3} m\u00b3` }), el("div", { className: "container-fields" }, fields)]));
  }
  $("cl-containers-note").replaceChildren(
    "Inside measures and payload from ",
    link(src.publisher, src.url),
    `, read on ${longDate(src.read_date)}. ${data.caveat} Change them if your forwarder gives you others; reloading the page brings back the published values.`
  );
  $("cv-container-source").replaceChildren(" \u00b7 ", link(`${src.publisher}, ${src.title}, read on ${longDate(src.read_date)}`, src.url));
}

function wire(formId, update) {
  const form = $(formId);
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", update);
  update();
}

async function init() {
  wire("fw-form", renderFabric);
  wire("yc-form", renderYarn);

  let data;
  try {
    const res = await fetch(CONTAINERS_URL);
    if (!res.ok) throw new Error("load");
    data = await res.json();
  } catch (e) {
    $("cl-form").addEventListener("submit", (ev) => ev.preventDefault());
    $("cl-reference").hidden = true;
    $("cl-result").replaceChildren(el("p", { className: "tool-error", text: "The container data could not be loaded. Reload the page." }));
    return;
  }
  buildContainerFields(data);
  wire("cl-form", () => renderContainers(data));
}

init();
