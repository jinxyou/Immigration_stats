/* Each level is a sorted key column followed by parallel Int32 count columns.
   Keys encode (area, birthplace). The first area in provinces holds Canada. */
const tables = new Map();
let catalog;

async function asset(name) {
  const response = await fetch('./data/' + name);
  if (!response.ok) throw Error('Could not load ' + name);
  if (name.endsWith('.json')) return response.json();
  if (!window.DecompressionStream) throw Error('Please use a browser supporting gzip streams');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
}

async function loadMap(layer) {
  return (await asset('map-' + layer + '.bin')).json();
}

async function loadTable(level, meta) {
  const [names, bytes] = await Promise.all([
    asset(level + '.json'),
    asset(level + '.bin').then(response => response.arrayBuffer())
  ]);
  const ids = ['', ...Object.keys(names)];
  const columns = 1 + meta.periods.length +
    meta.statuses.length * (1 + meta.ages.length + meta.genders.length);
  const values = new Int32Array(bytes);
  const length = values.length / columns;
  if (!Number.isInteger(length)) throw Error('Invalid census file');
  const keys = values.subarray(0, length);
  const width = meta.places.length;
  function find(area, place) {
    const target = area * width + place;
    let lo = 0, hi = length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (keys[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return keys[lo] === target ? lo : -1;
  }
  function count(row, column) {
    if (row < 0) return null;
    const n = values[(column + 1) * length + row];
    return n === -1 ? null : n;
  }
  return {ids, names, find, count};
}

function table(level, meta) {
  if (!tables.has(level)) {
    tables.set(level, loadTable(level, meta).catch(error => {
      tables.delete(level);
      throw error;
    }));
  }
  return tables.get(level);
}

async function explore(q) {
  const {level, area, origin, status, group, mode} = Object.fromEntries(q);
  if (!catalog) catalog = asset('catalog.json').catch(error => {
    catalog = null;
    throw error;
  });
  const meta = await catalog;
  document.querySelectorAll('.year').forEach(node => node.textContent = meta.year);
  const [local, current] = await Promise.all([
    table(level, meta), table(area ? level : 'provinces', meta)
  ]);
  const choices = meta.groups[group];
  const region = current.ids.indexOf(area);
  const place = meta.places.indexOf(origin || meta.total);
  const metric = meta.statuses.indexOf(status);
  const row = current.find(region, place);
  const ranking = [];
  if (mode === 'dest') {
    for (let i = 1; i < local.ids.length; i++) {
      const n = local.count(local.find(i, place), metric);
      if (n !== null) ranking.push([local.ids[i], n]);
    }
  } else {
    for (const name of choices) {
      const n = current.count(current.find(region, meta.places.indexOf(name)), metric);
      if (n !== null) ranking.push([name, n]);
    }
  }
  ranking.sort((a, b) => b[1] - a[1]);
  const stride = meta.statuses.length;
  const ageStart = stride + meta.periods.length;
  function breakdown(labels, start, step = 1) {
    return Object.fromEntries(labels.map((label, i) =>
      [label, current.count(row, start + step * i)]));
  }
  return {
    names: local.names, choices, ranking,
    statuses: breakdown(meta.statuses, 0),
    periods: breakdown(meta.periods, stride),
    age: breakdown(meta.ages, ageStart + metric, stride),
    gender: breakdown(meta.genders, ageStart + metric + stride * meta.ages.length, stride),
    population: current.count(current.find(region, meta.places.indexOf(meta.total)), metric)
  };
}
