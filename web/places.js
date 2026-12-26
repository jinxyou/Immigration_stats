/* Keep the select as the committed value. Typing only changes the suggestions. */
const normalizePlace = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const placeTypes = {
  provinces:'Province or territory', census_divisions:'Census division',
  census_subdivisions:'Census subdivision', Country:'Country or territory',
  Region:'Region', Continent:'Continent', Province:'Province or territory'
};

let areaIndex;
async function searchIndex(id) {
  if (id === 'origin') {
    const meta = await catalog;
    return Object.entries(meta.groups).flatMap(([type, names]) =>
      names.map(name => ({name, key:name, type, match:normalizePlace(name)})));
  }
  // Only download the additional name lists when someone searches.
  if (!areaIndex) {
    areaIndex = Promise.all([...$('level').options].map(async option => {
      const type = option.value;
      const names = data.level === type ? data.names : await asset(type + '.json');
      return Object.entries(names).map(([key,name]) =>
        ({name, key, type, match:normalizePlace(name)}));
    })).then(groups => groups.flat()).catch(error => {
      areaIndex = null;
      throw error;
    });
  }
  return areaIndex;
}

function placePicker(id) {
  const select = $(id), scope = $(id === 'area' ? 'level' : 'group');
  const input = $(id+'Search'), list = $(id+'List'), clear = $(id+'Clear');
  const container = input.parentElement;
  const first = select.options[0].text;
  let results = [], active = -1, revision = 0;

  function sync() {
    clear.hidden = !select.value;
    if (list.hidden) input.value = select.value ? text(id) : '';
  }
  function close() {
    revision++;
    list.hidden = true;
    input.placeholder = first;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    sync();
  }
  function commit(entry) {
    if (entry.type && entry.type !== scope.value) {
      scope.value = entry.type;
      // Hold the new selection until refresh installs the matching option list.
      select.replaceChildren(new Option(first,''), new Option(entry.name,entry.key));
      select.dataset.pending = 'true';
    }
    select.value = entry.key;
    close();
    input.blur();
    change(mode);
  }
  function append() {
    const start = list.children.length;
    for (let i=start; i<Math.min(start+30,results.length); i++) {
      const entry = results[i], row = document.createElement('div');
      row.id = id+'Choice'+i;
      row.role = 'option';
      row.setAttribute('aria-selected',entry.key === select.value);
      row.textContent = entry.name;
      if (entry.type) {
        const detail = document.createElement('small');
        detail.textContent = entry.name === 'Inside Canada' ? 'All Canadian birthplaces' : placeTypes[entry.type];
        row.append(detail);
      }
      row.onclick = () => commit(entry);
      list.append(row);
    }
  }
  function highlight(index) {
    list.children[active]?.classList.remove('highlight');
    active = index;
    if (index < 0) return;
    if (index >= list.children.length) append();
    const row = list.children[index];
    row.classList.add('highlight');
    input.setAttribute('aria-activedescendant',row.id);
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    if (row.offsetTop+row.offsetHeight > list.scrollTop+list.clientHeight)
      list.scrollTop = row.offsetTop+row.offsetHeight-list.clientHeight;
  }
  async function search() {
    const ticket = ++revision, query = normalizePlace(input.value);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    results = [];
    const local = () => [...select.options].slice(1).map(o =>
      ({name:o.text, key:o.value, type:scope.value, match:normalizePlace(o.text)}));
    if (!query) {
      results = [{key:'',name:first}, ...local()];
    } else {
      list.textContent = 'Searching…';
      let entries;
      try {entries = await searchIndex(id)}
      catch {entries = local()}
      if (ticket !== revision) return;
      const words = query.split(' ');
      function score(entry) {
        if (entry.match === query) return 0;
        if (normalizePlace(entry.name.split(',')[0]) === query)
          return entry.type === 'census_subdivisions' ? 1 : 2;
        return entry.match.startsWith(query) ? 3 : 4;
      }
      results = entries.filter(entry => words.every(word => entry.match.includes(word)))
        .sort((a,b) => score(a)-score(b) || Number(b.type===scope.value)-Number(a.type===scope.value)
          || a.name.localeCompare(b.name));
    }
    list.replaceChildren();
    list.scrollTop = 0;
    append();
    if (!results.length) list.textContent = 'No matching places';
    else if (query) highlight(0);
  }
  function open() {
    if (!list.hidden || !data) return;
    input.value = '';
    input.placeholder = id === 'area' ? 'Search cities, provinces...' : 'Search birthplaces...';
    list.hidden = false;
    input.setAttribute('aria-expanded','true');
    search();
  }
  list.onscroll = () => {
    if (list.scrollTop+list.clientHeight >= list.scrollHeight-30) append();
  };
  input.onfocus = input.onclick = open;
  input.oninput = search;
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key==='Escape') {close();input.blur();return}
    if (e.key==='Enter') {
      e.preventDefault();
      if (results[active]) commit(results[active]);
    } else if (e.key==='ArrowDown'||e.key==='ArrowUp') {
      e.preventDefault();
      open();
      if (results.length) highlight(Math.max(0,Math.min(results.length-1,active+(e.key==='ArrowDown'?1:-1))));
    }
  };
  list.onmousedown = e => e.preventDefault();
  document.addEventListener('pointerdown',e => {
    if (!list.hidden && !container.contains(e.target)) close();
  });
  document.addEventListener('focusin',e => {
    if (!list.hidden && !container.contains(e.target)) close();
  });
  clear.onclick = () => commit({key:''});
  return close;
}

