// Ejecutar con: node --test sistema-progreso/central/pruebas/central.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODIGO = fs.readFileSync(path.join(__dirname, '..', 'Central.gs'), 'utf8');
const ID_A = 'planillaAlumnaAAAAAAAAAAAAAAAAAAAAAA';
const ID_B = 'planillaAlumnoBBBBBBBBBBBBBBBBBBBBBB';
const CLAVE_A = 'AbCdEfGhJkLmNpQrStUvWxYz';   // 24 caracteres
const CLAVE_B = 'zYxWvUtSrQpNmLkJhGfEdCbA';

// ---- planillas falsas ----
let proximoGid = 100;
const hoja = (nombre, filas, { maxFilas, oculta = false } = {}) => ({
  getName: () => nombre,
  getSheetId: (() => { const g = proximoGid++; return () => g; })(),
  isSheetHidden: () => oculta,
  getMaxRows: () => maxFilas || filas.length,
  getLastRow: () => filas.length,
  getRange: (f, c, nf, nc) => ({
    getValues: () => Array.from({ length: Math.min(nf, filas.length - f + 1) }, (_, i) => {
      const fila = filas[f - 1 + i] || [];
      return Array.from({ length: nc }, (_, j) => (fila[c - 1 + j] === undefined ? '' : fila[c - 1 + j]));
    }),
  }),
});
const HOY = '2026-10-14';
const ID_FINANZAS = /FINANZAS_ID = '([^']+)'/.exec(CODIGO)[1];
const ID_JP = /PLANILLA_JP_ID = '([^']+)'/.exec(CODIGO)[1];
const ID_CATALOGO = /CATALOGO_ID = '([^']+)'/.exec(CODIGO)[1];
const ID_TURNOS = /TURNOS_ID = '([^']+)'/.exec(CODIGO)[1];
const planilla = hojas => ({ getSheets: () => hojas });
const fila = (nombre, ser, rep, ...kg) => ['', '', '', nombre, '', '', ser, rep, ...kg];
const ENCABEZADO_NUEVO = ['', '', '', 'Ejercicios ', 'Obs', '', 'SER', 'REP', 'KG', '', '', 'RIR'];
const ENCABEZADO_VIEJO = ['', '', '', 'Ejercicios ', 'Obs', '', 'Ser', 'Repeticiones ', '', '', '', '', '', 'Kilogramos'];
const semana = (n, filas, encabezado = ENCABEZADO_NUEVO, opciones) => hoja(`Semana ${n}`, [encabezado, ['', '', '', 'DÍA 1 '], ...filas], opciones);

function entorno({ alumnos = [], planillas = {}, enlaces = {}, drive = null, titulos = {} } = {}) {
  const celdasCache = new Map();
  const vence = new Map();
  const reloj = { t: Date.now() };
  const FechaReal = Date;
  class RelojFalso extends FechaReal { constructor(...a) { if (a.length) super(...a); else super(reloj.t); } static now() { return reloj.t; } static [Symbol.hasInstance](x) { return x instanceof FechaReal; } }
  const filasAlumnos = [['Nombre', 'Email', 'Planilla (link o ID)', 'Clave', 'Link'], ...alumnos];
  const avisos = [];
  const lecturasAlumnos = { n: 0 };
  const hojaAlumnos = {
    getName: () => 'Alumnos',
    getLastRow: () => filasAlumnos.length,
    getRange: (f, c, nf = 1, nc = 1) => ({
      getValues: () => (lecturasAlumnos.n++, null) || Array.from({ length: nf }, (_, i) => Array.from({ length: nc }, (_, j) => (filasAlumnos[f - 1 + i] || [])[c - 1 + j] ?? '')),
      // una celda con ficha/link de Drive muestra el nombre del archivo, pero guarda la dirección real
      getRichTextValues: () => Array.from({ length: nf }, (_, i) => [{ getLinkUrl: () => enlaces[f - 1 + i] || null }]),
      setValues: v => v.forEach((fila, i) => fila.forEach((x, j) => { (filasAlumnos[f - 1 + i] = filasAlumnos[f - 1 + i] || [])[c - 1 + j] = x; })),
      setValue(x) { (filasAlumnos[f - 1] = filasAlumnos[f - 1] || [])[c - 1] = x; return this; },
      setFontWeight() { return this; },
      setBackground() { return this; },
    }),
  };
  const ss = { getSheetByName: n => (n === 'Alumnos' ? hojaAlumnos : null), toast: t => avisos.push(t), getId: () => 'idDeLaPlanillaDeProgresoXXXXXXXXXXXXX' };
  const iterador = lista => { let i = 0; return { hasNext: () => i < lista.length, next: () => lista[i++] }; };
  const carpetaFalsa = c => ({ getName: () => c.nombre || 'Online', getFilesByType: () => iterador((c.archivos || []).map(a => ({ getId: () => a.id, getName: () => a.titulo }))), getFolders: () => iterador((c.carpetas || []).map(carpetaFalsa)), getFoldersByName: n => iterador((c.carpetas || []).filter(x => x.nombre === n).map(carpetaFalsa)) });
  const lecturas = { n: 0 };
  const ctx = vm.createContext({
    Date: RelojFalso, Math, Error, JSON, Map, Set, Logger: { log() {} },
    Utilities: { formatDate: () => HOY },
    DriveApp: { getFolderById: () => carpetaFalsa(drive || {}), getFileById: id => { if (!(id in titulos)) throw new Error('sin acceso'); return { getName: () => titulos[id] }; } },
    MimeType: { GOOGLE_SHEETS: 'sheet' },
    SpreadsheetApp: {
      newRichTextValue: () => { const r = {}; return { setText(t) { r.texto = t; return this; }, setLinkUrl(u) { r.enlace = u; return this; }, build: () => r }; },
      getActiveSpreadsheet: () => ss,
      openById: id => { if (id !== ID_CATALOGO && id !== ID_FINANZAS && id !== ID_JP && id !== ID_TURNOS) lecturas.n++; if (!planillas[id]) throw new Error('sin acceso'); return planillas[id]; },
    },
    CacheService: { getScriptCache: () => ({ get: k => (celdasCache.has(k) && !(vence.get(k) <= reloj.t) ? celdasCache.get(k) : null), put: (k, v, seg) => { celdasCache.set(k, v); vence.set(k, reloj.t + seg * 1000); } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ texto: t, setMimeType() { return this; } }) },
  });
  vm.runInContext(CODIGO + '\n;this.__api = { esHojaAsistencia_, leerSemana_, leerDiasTildados_, esFormatoNuevo_, leerReps_, fechasMarcadas_, objetivosMensuales_, leerPlanilla_, grupoDeCategoria_, armarCatalogo_, nombreDeTitulo_, nombreDePila_, armarMensajes, clasificarPlanillas_, previsualizarAlumnos, cargarAlumnosDeCarpeta, leerCatalogo_, fechaDePago_, sumarPagos_, membresiaDe_, controlarPagos, claveAlumno_, pagoDe_, revisarNombres, actualizarNombres, distancia_, nombresParecidos_, empaquetar_, desempaquetar_, doGet, reservasPendientes_, turnosDelAlumno_, idDePlanilla_, generarClaves, medirTiempos, ejerciciosDeSemana_, semanasConRutina_, estadoRutina_, analizarRutinas_, controlarRutinas };', ctx);
  const get = parametros => JSON.parse(ctx.__api.doGet({ parameter: parametros }).texto);
  return { api: ctx.__api, get, lecturas, reloj, cache: celdasCache, filas: filasAlumnos, avisos, lecturasAlumnos };
}

// ---- lectura de pestañas ----
test('un kilo vale para todas las series; un kilo por serie; el nombre se limpia', () => {
  const { api } = entorno();
  const r = api.leerSemana_([ENCABEZADO_NUEVO, ['', '', '', 'DÍA 1 '], fila('Sentadilla  C/B ', 3, 1, 120), fila('Dominadas Supinas', 3, 3, 10, 12.5, 15)]);
  assert.deepEqual(Array.from(r, s => [s.ejercicio, s.kg, s.reps, s.dia]), [
    ['Sentadilla C/B', 120, 1, 1], ['Sentadilla C/B', 120, 1, 1], ['Sentadilla C/B', 120, 1, 1],
    ['Dominadas Supinas', 10, 3, 1], ['Dominadas Supinas', 12.5, 3, 1], ['Dominadas Supinas', 15, 3, 1]]);
});

test('"5   C/L" son 5 repeticiones; tiempos, "-" y títulos de bloque no generan series', () => {
  const { api } = entorno();
  assert.deepEqual(JSON.parse(JSON.stringify(api.leerReps_('5   C/L'))), { reps: 5, porLado: true });
  assert.equal(api.leerReps_('30"'), null);
  const r = api.leerSemana_([ENCABEZADO_NUEVO, ['', '', '', 'DÍA 2'], ['', '', '', 'PRESS PLANO'], fila('Plancha', 3, '30"', 10), fila('Remo en TRX', 3, 12, '-'), fila('Remo', 3, '8 C/L', 35)]);
  assert.equal(r.length, 3);
});

test('detecta el formato nuevo por el encabezado y descarta el viejo', () => {
  const { api } = entorno();
  assert.equal(api.esFormatoNuevo_([ENCABEZADO_NUEVO]), true);
  assert.equal(api.esFormatoNuevo_([['', '', '', 'Ejercicios ', 'Obs', '', 'Ser', 'Rep', 'Kilogramos']]), true);
  assert.equal(api.esFormatoNuevo_([['', '', '', 'Ejercicios ', 'Obs', '', 'SER', '', 'KG', '', '', 'RIR']]), true);   // REP sin título (planilla de Leandro Doldan)
  assert.equal(api.esFormatoNuevo_([['', '', '', 'EJERCICIOS', 'OBS', '', 'SER', 'REP', '', 'KG']]), true);          // KG corrido a la columna J
  assert.equal(api.esFormatoNuevo_([['', '', '', 'EJERCICIOS', 'OBS', '', 'SER', 'REP']]), true);                    // sin título de KG
  assert.equal(api.esFormatoNuevo_([['', '', '', 'EJERCICIOS ', 'OBS ', 'SER ', 'REP ', 'KG ']]), false);            // columnas corridas: no se adivinan
  assert.equal(api.esFormatoNuevo_([ENCABEZADO_VIEJO]), false);
});

// ---- asistencia ----
test('fechas tildadas: solo las de casilleros en true, en orden', () => {
  const { api } = entorno();
  const d = (m, dia) => new Date(2026, m - 1, dia);
  const valores = [
    ['ENERO 2026'], ['LUN'],
    ['', '', '', d(1, 1), d(1, 2)], ['', '', '', true, false],
    [d(1, 5), d(1, 6)], [true, true],
  ];
  assert.deepEqual(Array.from(api.fechasMarcadas_(valores)), ['2026-01-01', '2026-01-05', '2026-01-06']);
});

test('objetivo de cada mes, leído de la fila de abajo del título', () => {
  const { api } = entorno();
  const v = [['OCTUBRE 2026', '', '', '', '', '', '', '', 'Objetivo'], ['LUN', '', '', '', '', '', '', '', 15], ['NOVIEMBRE 2026'], ['LUN', '', '', '', '', '', '', '', 0]];
  assert.deepEqual(JSON.parse(JSON.stringify(api.objetivosMensuales_(v))), { '2026-10': 15 }); // un 0 no es un objetivo
});

// ---- planilla completa ----
test('lee de la semana más nueva hacia atrás y se detiene en la primera pestaña con formato viejo', () => {
  const { api } = entorno();
  const ss = planilla([
    semana(94, [fila('Sentadilla C/B', 3, 5, 90)], ENCABEZADO_VIEJO),    // viejo: no se lee
    semana(95, [fila('Sentadilla C/B', 1, 5, 100)]),
    semana(97, [fila('Press Plano C/B', 1, 5, 80), fila('Remo en TRX', 3, 12, 40), fila('despegue c/b ', 2, 3, 140, 150)]),
    semana(96, [fila('Hip Trust C/B', 1, 6, 150)]),
    semana(93, [fila('Sentadilla C/B', 3, 5, 80)]),                       // detrás del viejo: tampoco
  ]);
  const r = api.leerPlanilla_(ss);
  // ahora entran todos los ejercicios con peso; las 3 series iguales del Remo valen una sola vez
  assert.deepEqual(Array.from(r.series, s => [s.semana, s.ejercicio, s.kg, s.reps]), [
    [95, 'Sentadilla C/B', 100, 5], [96, 'Hip Trust C/B', 150, 6],
    [97, 'Press Plano C/B', 80, 5], [97, 'Remo en TRX', 40, 12], [97, 'despegue c/b', 140, 3], [97, 'despegue c/b', 150, 3]]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.categorias)), {}, 'sin catálogo no hay categorías');
});

test('con catálogo usa el nombre del catálogo y agrega la categoría; lo que no está queda sin categoría', () => {
  const { api } = entorno();
  const catalogo = api.armarCatalogo_([
    ['Piernas_Rodilla_Dominante', 'Empuje_Tren_Superior', 'Core_Abdominales_Crunch'],
    ['Sentadilla C/B ', 'Press Plano C/B', 'Abdominales Sit Ups'],
    ['Prensa 45º', 'Press Plano C/M ', ''],
  ]);
  const ss = planilla([semana(1, [fila('sentadilla  c/b', 3, 5, 100), fila('Remo en TRX', 1, 12, 40), fila('press plano c/b', 1, 5, 80)]), semana(2, [fila('Sentadilla C/B', 1, 5, 100)])]);
  const r = api.leerPlanilla_(ss, catalogo);
  assert.deepEqual(Array.from(r.series, s => [s.semana, s.ejercicio, s.kg, s.reps]), [
    [1, 'Sentadilla C/B', 100, 5], [1, 'Remo en TRX', 40, 12], [1, 'Press Plano C/B', 80, 5], [2, 'Sentadilla C/B', 100, 5]]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.categorias)), { 'Sentadilla C/B': 'Tren inferior', 'Press Plano C/B': 'Tren superior' });
});

test('las columnas del catálogo se agrupan en tren superior, tren inferior y core', () => {
  const { api } = entorno();
  const g = t => api.grupoDeCategoria_(t);
  for (const t of ['Empuje_Tren_Superior', 'Traccion_Tren_Superior_Hor', 'Traccion_Tren_Superior_Ver', 'Biceps_Tren_Superior', 'Triceps_Tren_Superior', 'Hombros_Tren_Superior']) assert.equal(g(t), 'Tren superior', t);
  for (const t of ['Core_Abdominales_Crunch', 'Core_Plancha_Lateral', 'Core_Anti_Rotacion', 'Dead_Bug', 'TGU', 'Med Ball ']) assert.equal(g(t), 'Core', t);
  for (const t of ['Piernas_Rodilla_Dominante', 'Piernas_Gluteos', 'Piernas_Gemelos', 'Iso_Push', 'Derivados_OLY', 'Activadores', 'PLYO_BOX', 'PLYO_EXT']) assert.equal(g(t), 'Tren inferior', t);
  assert.equal(g('Columna_Nueva'), 'Otros');
  assert.equal(g(''), '');
  assert.equal(g(null), '');
  assert.deepEqual(JSON.parse(JSON.stringify(api.armarCatalogo_([['', 'Core_X'], ['sin título', 'a'], ['', ' b  c ']]))), [{ nombre: 'a', categoria: 'Core' }, { nombre: 'b c', categoria: 'Core' }]);
});

test('también lee la asistencia y los objetivos', () => {
  const { api } = entorno();
  const asistencia = hoja('Asistencia 2026', [
    ['OCTUBRE 2026', '', '', '', '', '', '', '', 'Objetivo'], ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM', '', 12],
    [new Date(2026, 9, 5), new Date(2026, 9, 6)], [true, false],
  ]);
  const r = api.leerPlanilla_(planilla([semana(1, [fila('Sentadilla C/B', 1, 5, 60)]), asistencia]));
  assert.deepEqual(Array.from(r.asistencia), ['2026-10-05']);
  assert.deepEqual(JSON.parse(JSON.stringify(r.objetivos)), { '2026-10': 12 });
});

// ---- web app ----
const alumnos = [
  ['Ana', 'ana@ejemplo.com', `https://docs.google.com/spreadsheets/d/${ID_A}/edit`, CLAVE_A, ''],
  ['Beto', 'beto@ejemplo.com', ID_B, CLAVE_B, ''],
];
const planillas = {
  [ID_A]: planilla([semana(1, [fila('Sentadilla C/B', 1, 5, 60)])]),
  [ID_B]: planilla([semana(1, [fila('Sentadilla C/B', 1, 5, 200)])]),
};

test('con la clave correcta devuelve solo los datos de ese alumno', () => {
  const { get } = entorno({ alumnos, planillas });
  const a = get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(a.ok, true);
  assert.equal(a.nombre, 'Ana');
  assert.deepEqual(a.series.map(s => s.kg), [60]);
  const b = get({ accion: 'progreso', clave: CLAVE_B });
  assert.deepEqual(b.series.map(s => s.kg), [200]);
  assert.ok(!JSON.stringify(a).includes('ana@ejemplo.com'), 'no devuelve el email');
  assert.ok(!JSON.stringify(a).includes(ID_B), 'no devuelve datos ni links de otro alumno');
});

test('claves mal formadas, inventadas o vacías no devuelven nada', () => {
  const { get, lecturas } = entorno({ alumnos, planillas });
  for (const clave of ['', 'corta', CLAVE_A + 'x', 'x'.repeat(24), CLAVE_A.toLowerCase(), undefined]) {
    const r = get({ accion: 'progreso', clave });
    assert.equal(r.ok, false, `clave ${clave}`);
    assert.ok(!('series' in r));
  }
  assert.equal(lecturas.n, 0, 'ni siquiera abrió una planilla');
  assert.equal(get({ accion: 'otra', clave: CLAVE_A }).ok, false);
});

test('probar muchas claves inventadas no bloquea a un alumno con su clave válida', () => {
  const { get } = entorno({ alumnos, planillas });
  for (let i = 0; i < 500; i++) assert.equal(get({ accion: 'progreso', clave: 'x'.repeat(23) + (i % 10) }).ok, false);
  assert.equal(get({ accion: 'progreso', clave: CLAVE_A }).ok, true);
});

test('las claves inventadas no leen la planilla de alumnos cada vez', () => {
  const { get, lecturasAlumnos } = entorno({ alumnos, planillas });
  for (let i = 0; i < 50; i++) get({ accion: 'progreso', clave: 'y'.repeat(23) + (i % 10) });
  assert.ok(lecturasAlumnos.n <= 2, `se leyó ${lecturasAlumnos.n} veces`); // la lista queda en memoria
});

test('la segunda consulta usa la memoria y no vuelve a abrir la planilla', () => {
  const { get, lecturas } = entorno({ alumnos, planillas });
  get({ accion: 'progreso', clave: CLAVE_A });
  get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(lecturas.n, 1);
});

test('si la planilla no se puede abrir, responde un error sin detalles internos', () => {
  const { get } = entorno({ alumnos, planillas: {} });
  const r = get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(r.ok, false);
  assert.ok(!/sin acceso/.test(r.error));
});

test('el link o el ID de la planilla se reconocen', () => {
  const { api } = entorno();
  assert.equal(api.idDePlanilla_(`https://docs.google.com/spreadsheets/d/${ID_A}/edit?usp=drivesdk`), ID_A);
  assert.equal(api.idDePlanilla_(ID_B), ID_B);
  assert.equal(api.idDePlanilla_('hola'), '');
  assert.equal(api.idDePlanilla_(''), '');
});

// ---- generarClaves ----
test('generarClaves le pone clave y link a quien no tiene, sin tocar las claves que ya existen', () => {
  const { api, filas } = entorno({ alumnos: [
    ['Ana', 'a@x.com', ID_A, '', ''],
    ['Beto', 'b@x.com', ID_B, CLAVE_B, 'link-viejo'],
  ] });
  api.generarClaves();
  assert.match(filas[1][3], /^[a-zA-Z0-9]{24}$/);
  assert.equal(filas[1][4], 'https://juanpablogomezesc-glitch.github.io/P-gina-web-/progreso.html?c=' + filas[1][3]);
  assert.equal(filas[2][3], CLAVE_B);
  assert.equal(filas[2][4], 'link-viejo');
});

test('generarClaves reconoce la planilla aunque la celda sea una ficha de Drive con solo el nombre del archivo', () => {
  const { api, filas, avisos } = entorno({
    alumnos: [['Juan Pablo', 'jp@x.com', 'Juan Pablo Gomez', '', '']],
    enlaces: { 1: `https://docs.google.com/spreadsheets/d/${ID_A}/edit?usp=drivesdk` },
  });
  api.generarClaves();
  assert.match(filas[1][3], /^[a-zA-Z0-9]{24}$/);
  assert.match(avisos.join(' '), /1 alumno/);
});

test('generarClaves avisa por qué se saltea una fila: sin nombre o con un link que no reconoce', () => {
  const { api, filas, avisos } = entorno({ alumnos: [['', 'a@x.com', ID_A, '', ''], ['Beto', 'b@x.com', 'Juan Pablo Gomez', '', '']] });
  api.generarClaves();
  assert.equal(filas[1][3] || '', '');
  assert.equal(filas[2][3] || '', '');
  const texto = avisos.join(' ');
  assert.match(texto, /0 alumno/);
  assert.match(texto, /Fila 2: falta el nombre/);
  assert.match(texto, /Fila 3 \(Beto\): no reconozco el link/);
});

test('doGet también encuentra al alumno cuando su planilla es una ficha de Drive', () => {
  const { get } = entorno({
    alumnos: [['Ana', 'a@x.com', 'Mi planilla', CLAVE_A, '']],
    enlaces: { 1: `https://docs.google.com/spreadsheets/d/${ID_A}/edit` },
    planillas: { [ID_A]: planillas[ID_A] },
  });
  assert.equal(get({ accion: 'progreso', clave: CLAVE_A }).ok, true);
});

// ---- última actualización y "Actualizar" ----
test('la respuesta dice cuándo se leyó la planilla', () => {
  const { get } = entorno({ alumnos, planillas });
  const r = get({ accion: 'progreso', clave: CLAVE_A });
  assert.ok(Math.abs(Date.now() - Date.parse(r.actualizado)) < 5000);
});

test('"fresco" no vuelve a leer la planilla si los datos tienen menos de 30 segundos', () => {
  const { get, lecturas } = entorno({ alumnos, planillas });
  get({ accion: 'progreso', clave: CLAVE_A });
  get({ accion: 'progreso', clave: CLAVE_A, fresco: '1' });
  get({ accion: 'progreso', clave: CLAVE_A, fresco: '1' });
  assert.equal(lecturas.n, 1);
});

test('"fresco" sí vuelve a leer la planilla cuando los datos guardados tienen más de 30 segundos', () => {
  const { get, lecturas, cache } = entorno({ alumnos, planillas });
  get({ accion: 'progreso', clave: CLAVE_A });
  const vieja = JSON.parse(cache.get('p_' + CLAVE_A));
  vieja.actualizado = new Date(Date.now() - 60000).toISOString();   // se leyó hace un minuto
  cache.set('p_' + CLAVE_A, JSON.stringify(vieja));
  get({ accion: 'progreso', clave: CLAVE_A });                        // sin "fresco" sigue usando lo guardado
  assert.equal(lecturas.n, 1);
  const r = get({ accion: 'progreso', clave: CLAVE_A, fresco: '1' });  // con "fresco" lee de nuevo
  assert.equal(lecturas.n, 2);
  assert.ok(Date.now() - Date.parse(r.actualizado) < 5000);
});

test('"fresco" con una clave inválida no devuelve nada ni lee planillas', () => {
  const { get, lecturas } = entorno({ alumnos, planillas });
  const r = get({ accion: 'progreso', clave: 'z'.repeat(24), fresco: '1' });
  assert.equal(r.ok, false);
  assert.equal(lecturas.n, 0);
});

// ---- la pestaña "Control Mensual" (la que usan los alumnos) ----
const calendarioControlMensual = nombre => hoja(nombre, [
  [new Date(2026, 9, 1), '', '', '', '', '', '', '', 'Objetivo', 'Realizados'],              // título: una fecha mostrada como mes
  ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM', '', 16],                                  // encabezado + objetivo en la columna I
  ['', '', '', new Date(2026, 9, 1), new Date(2026, 9, 2), new Date(2026, 9, 3), new Date(2026, 9, 4)],
  ['', '', '', true, false, true, false],
  [new Date(2026, 9, 5), new Date(2026, 9, 6)],
  [true, true],
]);

test('las pestañas "Control Mensual" y "Asistencia AAAA" cuentan; "Control Mensual (anterior)" no', () => {
  const { api } = entorno();
  assert.equal(api.esHojaAsistencia_('Control Mensual'), true);
  assert.equal(api.esHojaAsistencia_(' control mensual '), true);
  assert.equal(api.esHojaAsistencia_('Asistencia 2026'), true);
  assert.equal(api.esHojaAsistencia_('Control Mensual (anterior)'), false);
  assert.equal(api.esHojaAsistencia_('Semana 5'), false);
});

test('lee los días tildados y el objetivo de "Control Mensual", con el título del mes como fecha', () => {
  const { api } = entorno();
  const r = api.leerPlanilla_(planilla([semana(1, [fila('Sentadilla C/B', 1, 5, 60)]), calendarioControlMensual('Control Mensual')]));
  assert.deepEqual(Array.from(r.asistencia), ['2026-10-01', '2026-10-03', '2026-10-05', '2026-10-06']);
  assert.deepEqual(JSON.parse(JSON.stringify(r.objetivos)), { '2026-10': 16 });
});

test('la pestaña "Control Mensual (anterior)" no suma días', () => {
  const { api } = entorno();
  const r = api.leerPlanilla_(planilla([calendarioControlMensual('Control Mensual (anterior)')]));
  assert.deepEqual(Array.from(r.asistencia), []);
});

test('medirTiempos informa cada paso y el total, y pide una planilla si falta', () => {
  const { api } = entorno({ planillas: { [ID_A]: planilla([semana(1, [fila('Sentadilla C/B', 1, 5, 60)]), calendarioControlMensual('Control Mensual')]) } });
  const lineas = api.medirTiempos(ID_A);
  const texto = Array.from(lineas).join('\n');
  for (const paso of ['Abrir la planilla', 'Listar las pestañas', 'Leer el nombre de 2 pestañas', 'Lectura completa', 'Series leídas: 1 · días tildados en el calendario: 4', 'Ocupa en memoria', 'TOTAL']) assert.ok(texto.includes(paso), paso);
  assert.throws(() => api.medirTiempos(''), /Pegá el link/);
});

// ---- botón "Mi rutina" ----
test('la respuesta trae el link de la planilla del alumno, abierto en la pestaña de la semana más nueva', () => {
  const nueva = semana(103, [fila('Sentadilla C/B', 1, 5, 60)]);
  const { get } = entorno({ alumnos, planillas: { [ID_A]: planilla([semana(102, []), nueva, semana(101, [])]), [ID_B]: planillas[ID_B] } });
  const r = get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(r.rutina, `https://docs.google.com/spreadsheets/d/${ID_A}/edit#gid=${nueva.getSheetId()}`);
  assert.equal(r.rutinaSemana, 103);
  assert.ok(!JSON.stringify(r).includes(ID_B), 'nada de otro alumno');
  assert.ok(!('semanaActual' in r), 'el dato interno no sale');
});

test('si la pestaña más nueva está oculta, el link abre la planilla sin apuntar a esa pestaña', () => {
  const { get } = entorno({ alumnos, planillas: { [ID_A]: planilla([semana(5, [], ENCABEZADO_NUEVO, { oculta: true })]) } });
  const r = get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(r.rutina, `https://docs.google.com/spreadsheets/d/${ID_A}/edit`);
  assert.equal(r.rutinaSemana, 5);
});

test('un alumno sin pestañas de semana recibe el link a la planilla y ninguna semana', () => {
  const { get } = entorno({ alumnos, planillas: { [ID_A]: planilla([]) } });
  const r = get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(r.rutina, `https://docs.google.com/spreadsheets/d/${ID_A}/edit`);
  assert.equal(r.rutinaSemana, null);
});

test('cada alumno recibe el link de su propia planilla y nunca el del otro', () => {
  const { get } = entorno({ alumnos, planillas });
  assert.ok(get({ accion: 'progreso', clave: CLAVE_A }).rutina.includes(ID_A));
  assert.ok(get({ accion: 'progreso', clave: CLAVE_B }).rutina.includes(ID_B));
  assert.ok(!get({ accion: 'progreso', clave: CLAVE_B }).rutina.includes(ID_A));
});

test('la respuesta del dashboard trae las categorías de los ejercicios del catálogo', () => {
  const catalogo = { getSheets: () => [{ getDataRange: () => ({ getValues: () => [['Piernas_Rodilla_Dominante', 'Empuje_Tren_Superior'], ['Sentadilla C/B', 'Press Plano C/B']] }) }] };
  const { get } = entorno({ alumnos, planillas: { ...planillas, [ID_CATALOGO]: catalogo } });
  const a = get({ accion: 'progreso', clave: CLAVE_A });
  assert.deepEqual(a.series.map(s => s.ejercicio), ['Sentadilla C/B']);
  assert.deepEqual(a.categorias, { 'Sentadilla C/B': 'Tren inferior' });
});

test('si el catálogo no se puede leer, el dashboard sigue funcionando sin categorías', () => {
  const { get } = entorno({ alumnos, planillas });
  const a = get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(a.ok, true);
  assert.deepEqual(a.categorias, {});
});

// ---- semanas viejas guardadas ----
function planillaConLecturas(cantidad) {
  const lecturas = {};
  const hojas = [];
  for (let n = 1; n <= cantidad; n++) {
    const h = semana(n, [fila('Sentadilla C/B', 1, 5, 50 + n), fila('Prensa 45º', 1, 8, 100 + n)]);
    const getRange = h.getRange;
    h.getRange = (...a) => { lecturas[n] = (lecturas[n] || 0) + 1; return getRange(...a); };
    hojas.push(h);
  }
  return { ss: planilla(hojas), lecturas };
}

test('guarda las semanas cerradas y en la lectura siguiente solo relee las más nuevas, con el mismo resultado', () => {
  const { api } = entorno();
  const a = planillaConLecturas(10);
  const completa = api.leerPlanilla_(a.ss, []);
  assert.equal(completa.historia.hasta, 7, 'se releen siempre las 3 semanas más nuevas');
  assert.deepEqual(Array.from(completa.historia.series, s => s.semana).filter((v, i, t) => t.indexOf(v) === i), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(Object.keys(a.lecturas).length, 10, 'la primera vez lee todo');

  const b = planillaConLecturas(10);
  const previo = JSON.parse(JSON.stringify(completa.historia));
  const incremental = api.leerPlanilla_(b.ss, [], previo);
  assert.deepEqual(Object.keys(b.lecturas).map(Number).sort((x, y) => x - y), [8, 9, 10], 'solo las 3 últimas');
  assert.deepEqual(JSON.parse(JSON.stringify(incremental.series)), JSON.parse(JSON.stringify(completa.series)));
});

test('si aparece una semana nueva, la que se cerró se agrega al historial', () => {
  const { api } = entorno();
  const completa = api.leerPlanilla_(planillaConLecturas(10).ss, []);
  const b = planillaConLecturas(11);
  const r = api.leerPlanilla_(b.ss, [], JSON.parse(JSON.stringify(completa.historia)));
  assert.deepEqual(Object.keys(b.lecturas).map(Number).sort((x, y) => x - y), [8, 9, 10, 11]);
  assert.equal(r.historia.hasta, 8);
  assert.equal(new Set(Array.from(r.series, s => s.semana)).size, 11);
});

test('un historial que no sirve (inventado, de otra planilla más nueva o mal formado) se ignora y se lee todo', () => {
  const { api } = entorno();
  for (const previo of [null, undefined, {}, { hasta: 50, series: [] }, { hasta: 'x', series: [] }, { hasta: 5 }, { hasta: 0, series: [] }]) {
    const b = planillaConLecturas(10);
    const r = api.leerPlanilla_(b.ss, [], previo);
    assert.equal(Object.keys(b.lecturas).length, 10, JSON.stringify(previo));
    assert.equal(new Set(Array.from(r.series, s => s.semana)).size, 10);
  }
});

test('la categoría se calcula con el catálogo actual también para las semanas guardadas', () => {
  const { api } = entorno();
  const catalogo = api.armarCatalogo_([['Piernas_Empuje'], ['Prensa 45º']]);
  const previo = { hasta: 7, series: [{ semana: 1, ejercicio: 'Prensa 45º', kg: 100, reps: 8 }] };
  const r = api.leerPlanilla_(planillaConLecturas(10).ss, catalogo, previo);
  assert.equal(r.categorias['Prensa 45º'], 'Tren inferior');
});

test('la respuesta del dashboard no incluye el historial interno', () => {
  const { get } = entorno({ alumnos, planillas });
  assert.ok(!('historia' in get({ accion: 'progreso', clave: CLAVE_A })));
});

// ---- tildes de día (casilla en la columna C, a la izquierda de cada "DÍA n") ----
const conTilde = (casilla, titulo) => ['', '', casilla, titulo];

test('tildes de día: lee la casilla de cada DÍA n; sin casilla no cuenta', () => {
  const { api } = entorno();
  const r = api.leerDiasTildados_([ENCABEZADO_NUEVO, conTilde(true, 'DÍA 1 '), fila('Sentadilla C/B', 3, 5, 100), conTilde(false, 'DÍA 2'), ['', '', '', 'DÍA 3'], conTilde('', 'DÍA 4')]);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), [{ dia: 1, hecho: true }, { dia: 2, hecho: false }]);
});

test('tildes de día: una semana sin ninguna casilla (anterior a los tildes) no devuelve nada', () => {
  const { api } = entorno();
  assert.deepEqual(Array.from(api.leerDiasTildados_([ENCABEZADO_NUEVO, ['', '', '', 'DÍA 1 '], ['', '', '', 'DÍA 2']])), []);
});

test('tildes de día: la letra A/B/C de un ejercicio en la columna C no se toma por un tilde', () => {
  const { api } = entorno();
  const r = api.leerDiasTildados_([ENCABEZADO_NUEVO, conTilde(true, 'DÍA 1'), ['', '', 'A', 'Pin Squat', '', '', 2, 5, 90]]);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), [{ dia: 1, hecho: true }]);
});

test('la planilla completa trae los tildes por semana, ordenados, y no rompe a las semanas sin casillas', () => {
  const { api } = entorno();
  const conCasillas = (n, hechos) => hoja(`Semana ${n}`, [ENCABEZADO_NUEVO, conTilde(hechos[0], 'DÍA 1'), fila('Sentadilla C/B', 3, 5, 100), conTilde(hechos[1], 'DÍA 2')]);
  const ss = planilla([conCasillas(102, [true, false]), semana(101, [fila('Sentadilla C/B', 3, 5, 95)]), conCasillas(103, [true, true])]);
  const r = api.leerPlanilla_(ss);
  assert.deepEqual(JSON.parse(JSON.stringify(r.dias)), [
    { semana: 102, dia: 1, hecho: true }, { semana: 102, dia: 2, hecho: false },
    { semana: 103, dia: 1, hecho: true }, { semana: 103, dia: 2, hecho: true }]);
});

// ---- los tildes y la memoria de semanas viejas ----
const semanaConCasillas = (n, hechos) => hoja(`Semana ${n}`, [ENCABEZADO_NUEVO, conTilde(hechos[0], 'DÍA 1'), fila('Sentadilla C/B', 3, 5, 100), conTilde(hechos[1], 'DÍA 2')]);
const siete = () => planilla([100, 101, 102, 103, 104, 105, 106].map(n => semanaConCasillas(n, [n % 2 === 0, true])));

test('las semanas viejas guardadas en la memoria conservan sus tildes y las recientes se leen de nuevo', () => {
  const { api } = entorno();
  const completa = JSON.parse(JSON.stringify(api.leerPlanilla_(siete(), [])));
  assert.equal(completa.dias.length, 14);
  // segunda lectura con la memoria de la primera: las semanas hasta la 103 no se leen y sus tildes igual están
  const segunda = JSON.parse(JSON.stringify(api.leerPlanilla_(siete(), [], JSON.parse(JSON.stringify(completa.historia)))));
  assert.deepEqual(segunda.dias, completa.dias);
  assert.equal(completa.historia.hasta, 103);
  assert.ok(completa.historia.dias.every(d => d.semana <= 103));
});

test('una memoria guardada antes de los tildes (sin "dias") no se usa: se relee todo y no se pierden tildes', () => {
  const { api } = entorno();
  const completa = JSON.parse(JSON.stringify(api.leerPlanilla_(siete(), [])));
  const viejaSinDias = { hasta: completa.historia.hasta, series: completa.historia.series };
  const r = JSON.parse(JSON.stringify(api.leerPlanilla_(siete(), [], viejaSinDias)));
  assert.deepEqual(r.dias, completa.dias);
});

// ---- los pesos de un día solo cuentan cuando el día está tildado ----
test('los pesos de un día sin tildar no cuentan (no generan récords); al tildarlo aparecen', () => {
  const { api } = entorno();
  const semana58 = (tilde1, tilde2) => hoja('Semana 58', [ENCABEZADO_NUEVO,
    conTilde(tilde1, 'DÍA 1'), fila('Sentadilla C/B', 1, 5, 100), conTilde(tilde2, 'DÍA 2'), fila('Press Plano C/B', 1, 5, 80), conTilde(false, 'DÍA 3'), fila('Despegue C/B', 1, 5, 120)]);
  const ver = ss => Array.from(api.leerPlanilla_(ss, []).series, x => `${x.ejercicio}:${x.kg}`);
  assert.deepEqual(ver(planilla([semana58(true, true)])), ['Sentadilla C/B:100', 'Press Plano C/B:80'], 'día 3 sin tildar: no entra');
  assert.deepEqual(ver(planilla([semana58(true, false)])), ['Sentadilla C/B:100'], 'día 2 todavía sin tildar');
  assert.deepEqual(ver(planilla([semana58(false, false)])), [], 'ningún día tildado: la semana en curso no aporta nada');
});

test('los días sin casilla (semanas viejas) cuentan siempre, y también un día ya tildado en una semana anterior', () => {
  const { api } = entorno();
  const ss = planilla([
    semana(56, [fila('Sentadilla C/B', 1, 5, 90)]),                                   // sin casillas
    hoja('Semana 57', [ENCABEZADO_NUEVO, conTilde(true, 'DÍA 1'), fila('Sentadilla C/B', 1, 5, 95), conTilde(false, 'DÍA 2'), fila('Press Plano C/B', 1, 5, 70)]),
  ]);
  assert.deepEqual(Array.from(api.leerPlanilla_(ss, []).series, x => `${x.semana}:${x.ejercicio}:${x.kg}`), ['56:Sentadilla C/B:90', '57:Sentadilla C/B:95']);
});

test('la respuesta del dashboard no trae los pesos de los días sin tildar', () => {
  const planillaAlumna = planilla([hoja('Semana 58', [ENCABEZADO_NUEVO, conTilde(true, 'DÍA 1'), fila('Sentadilla C/B', 1, 5, 100), conTilde(false, 'DÍA 2'), fila('Press Plano C/B', 1, 5, 80)])]);
  const { get } = entorno({ alumnos, planillas: { ...planillas, [ID_A]: planillaAlumna } });
  assert.deepEqual(get({ accion: 'progreso', clave: CLAVE_A }).series.map(s => s.ejercicio), ['Sentadilla C/B']);
});

// ---- memoria: el historial vence a las 6 horas de armado (no se renueva con cada visita) y no se guarda si quedó incompleto ----
test('una semana futura creada por adelantado (vacía) no hace que la semana en curso se guarde como cerrada', () => {
  const { api } = entorno();
  const hojas = [];
  for (let n = 1; n <= 10; n++) hojas.push(semana(n, [fila('Sentadilla C/B', 1, 5, 50 + n)]));
  for (let n = 11; n <= 15; n++) hojas.push(semana(n, [])); // cinco semanas futuras, todavía vacías
  const r = api.leerPlanilla_(planilla(hojas), []);
  assert.equal(r.historia.hasta, 7, 'cuenta desde la última semana con actividad (10), no desde la pestaña más nueva (15)');
  assert.equal(r.semanaActual.n, 15, 'el botón Mi rutina sigue apuntando a la pestaña más nueva');
});

test('si la lectura se corta por un encabezado roto en una semana reciente, el historial incompleto no se guarda', () => {
  const { api } = entorno();
  const roto = hoja('Semana 9', [['', '', '', 'algo roto'], ['', '', '', 'DÍA 1 '], fila('Sentadilla C/B', 1, 5, 99)]);
  const hojas = [roto];
  for (let n = 1; n <= 8; n++) hojas.push(semana(n, [fila('Sentadilla C/B', 1, 5, 50 + n)]));
  hojas.push(semana(10, [fila('Sentadilla C/B', 1, 5, 110)]), semana(11, [fila('Sentadilla C/B', 1, 5, 111)]), semana(12, [fila('Sentadilla C/B', 1, 5, 112)]));
  const r = api.leerPlanilla_(planilla(hojas), []);
  assert.equal(r.historia, null, 'la semana 9 está dentro de lo reciente y no se pudo leer: no se guarda');
  assert.deepEqual(Array.from(r.series, s => s.semana), [10, 11, 12]);
});

test('si el formato viejo está lejos en el pasado, el historial sí se guarda', () => {
  const { api } = entorno();
  const hojas = [semana(1, [fila('Sentadilla C/B', 1, 5, 40)], ENCABEZADO_VIEJO)];
  for (let n = 2; n <= 12; n++) hojas.push(semana(n, [fila('Sentadilla C/B', 1, 5, 50 + n)]));
  const r = api.leerPlanilla_(planilla(hojas), []);
  assert.ok(r.historia && r.historia.hasta === 9);
});

test('empaquetar y desempaquetar devuelven lo mismo y ocupan unas 5 veces menos', () => {
  const { api } = entorno();
  const series = [], dias = [];
  for (let w = 1; w <= 60; w++) for (let e = 0; e < 25; e++) series.push({ semana: w, ejercicio: `Ejercicio número ${e} C/B`, kg: 20 + e + w / 2, reps: 5 + (e % 4) });
  for (let w = 1; w <= 60; w++) for (let d = 1; d <= 4; d++) dias.push({ semana: w, dia: d, hecho: d !== 4 });
  const paq = api.empaquetar_(series, dias);
  assert.deepEqual(JSON.parse(JSON.stringify(api.desempaquetar_(paq))), { series, dias });
  const antes = JSON.stringify({ series, dias }).length, despues = JSON.stringify(paq).length;
  assert.ok(despues * 3 < antes, `${antes} → ${despues}`);
  assert.ok(despues < 100 * 1024, 'un alumno con 60 semanas y 25 ejercicios entra en los 100 KB de Google');
});

test('el historial guardado no se renueva con cada visita: una corrección en una semana vieja llega al alumno en 6 horas como máximo', () => {
  const hojas = [];
  for (let n = 1; n <= 10; n++) hojas.push(semana(n, [fila('Sentadilla C/B', 1, 5, 50 + n)]));
  const { get, reloj } = entorno({ alumnos, planillas: { ...planillas, [ID_A]: planilla(hojas) } });
  const kgSemana2 = () => get({ accion: 'progreso', clave: CLAVE_A, fresco: '1' }).series.find(x => x.semana === 2).kg;
  assert.equal(kgSemana2(), 52);
  // se corrige la semana 2 en la planilla (el fake lee las filas de la hoja cada vez)
  hojas.find(h => h.getName() === 'Semana 2').getRange(1, 1, 5, 14).getValues; // la hoja existe
  const corregida = semana(2, [fila('Sentadilla C/B', 1, 5, 99)]);
  hojas[hojas.findIndex(h => h.getName() === 'Semana 2')] = corregida;
  for (const horas of [1, 2, 3, 4, 5]) { reloj.t += 3600 * 1000; assert.equal(kgSemana2(), 52, `a las ${horas} h sigue el valor guardado`); } // visitas seguidas no renuevan el historial
  reloj.t += 3600 * 1000 + 1000; // pasaron más de 6 horas desde que se armó
  assert.equal(kgSemana2(), 99, 'después de 6 horas se relee todo');
});

test('lo que cambia en las semanas recientes llega enseguida, aunque el historial esté guardado', () => {
  const hojas = [];
  for (let n = 1; n <= 10; n++) hojas.push(semana(n, [fila('Sentadilla C/B', 1, 5, 50 + n)]));
  const { get, reloj } = entorno({ alumnos, planillas: { ...planillas, [ID_A]: planilla(hojas) } });
  get({ accion: 'progreso', clave: CLAVE_A });
  hojas[9] = semana(10, [fila('Sentadilla C/B', 1, 5, 200)]);
  reloj.t += 40 * 1000;
  assert.equal(get({ accion: 'progreso', clave: CLAVE_A, fresco: '1' }).series.find(x => x.semana === 10).kg, 200);
});

test('la respuesta guardada por 5 minutos sale igual que la recién leída', () => {
  const { get } = entorno({ alumnos, planillas });
  const primera = get({ accion: 'progreso', clave: CLAVE_A });
  const segunda = get({ accion: 'progreso', clave: CLAVE_A });
  assert.deepEqual(segunda, primera);
});

// ---- contrato: Central.gs y calculos.js comparan nombres de ejercicio igual ----
test('claveNombre_ (script) y clave (página) normalizan los nombres exactamente igual', () => {
  const calculos = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'progreso', 'calculos.js'), 'utf8');
  const claveWeb = new Function('return ' + /const clave = (t => [^\n]+);/.exec(calculos)[1])();
  const claveScript = new Function('return ' + /const claveNombre_ = (t => [^\n]+);/.exec(CODIGO)[1])();
  const nombres = ['Sentadilla C/B', '  sentadilla   c/b ', 'SENTADILLA C/B', 'Prensa 45º', 'Peso Muerto Rumano C/M ', 'Dominadas Pronas', 'Remo Polea Baja Neutra', 'Abdominales con Disco Arriba', 'Hip Trust 1pp C/M', 'Sillón Cuadríceps', 'ÑANDÚ é ü', '', 'a\tb\nc'];
  for (const n of nombres) assert.equal(claveWeb(n), claveScript(n), JSON.stringify(n));
});

// ---- carga de alumnos desde la carpeta de Drive ----
const idA = n => `planillaDeLaAlumna${n}`.padEnd(40, 'X');

test('el nombre del alumno sale del título de la planilla', () => {
  const { api } = entorno();
  for (const [titulo, nombre] of [['Dana Montenegro', 'Dana Montenegro'], ['  Dana   Montenegro ', 'Dana Montenegro'], ['Planilla Dana Montenegro', 'Dana Montenegro'], ['Planilla de Dana Montenegro - Online', 'Dana Montenegro'], ['Dana Montenegro (2026)', 'Dana Montenegro'], ['Rutina: Beto Pérez', 'Beto Pérez'], ['Planilla', 'Planilla']])
    assert.equal(api.nombreDeTitulo_(titulo), nombre, titulo);
});

test('previsualizar no escribe nada y separa nuevas, ya cargadas y salteadas (tu planilla y los modelos); las subcarpetas no cuentan', () => {
  const drive = { archivos: [{ id: idA(1), titulo: 'Dana Montenegro' }, { id: idA(2), titulo: 'Beto Pérez' }, { id: 'modeloModeloModeloModeloModelo1', titulo: 'Planilla modelo' }, { id: 'miPlanillaMiPlanillaMiPlanilla11', titulo: 'Juan Pablo Gomez' }],
    carpetas: [{ archivos: [{ id: 'catalogoCatalogoCatalogoCatalogo1', titulo: 'A Dashboard Excercise' }, { id: idA(3), titulo: 'Carla Ruiz' }, { id: idA(1), titulo: 'Dana Montenegro' }] }] };
  const { api, filas } = entorno({ drive, alumnos: [['Beto', 'beto@ejemplo.com', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, CLAVE_B, '']] });
  const antes = JSON.stringify(filas);
  const lineas = Array.from(api.previsualizarAlumnos()).join('\n');
  assert.match(lineas, /CARPETA LEÍDA: "Online" \(4 planillas directamente adentro/, 'dice qué carpeta lee y cuántas planillas tiene adentro');
  assert.match(lineas, /A CARGAR \(1\): Dana Montenegro/, 'solo las que están directamente en la carpeta; Carla está en una subcarpeta y no cuenta');
  assert.ok(!/Carla/.test(lineas), 'las subcarpetas no se miran');
  assert.match(lineas, /YA CARGADAS: 1/);
  assert.match(lineas, /SALTEADAS.*\(2\)/, 'el modelo y tu planilla; el catálogo está en una subcarpeta y ni se mira');
  assert.equal(JSON.stringify(filas), antes, 'no escribió nada');
});

test('cargar agrega una fila por alumno nuevo, con su link y su clave, y no toca las que ya estaban', () => {
  const drive = { archivos: [{ id: idA(1), titulo: 'Dana Montenegro' }, { id: idA(2), titulo: 'Beto Pérez' }] };
  const { api, filas } = entorno({ drive, alumnos: [['Beto', 'beto@ejemplo.com', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, CLAVE_B, `https://x/?c=${CLAVE_B}`]] });
  assert.equal(api.cargarAlumnosDeCarpeta(), 1);
  assert.equal(filas.length, 3, 'encabezado + Beto + Dana');
  assert.deepEqual(filas[1].slice(0, 4), ['Beto', 'beto@ejemplo.com', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, CLAVE_B], 'Beto sin cambios');
  assert.equal(filas[2][0], 'Dana Montenegro');
  assert.equal(filas[2][2], `https://docs.google.com/spreadsheets/d/${idA(1)}/edit`);
  assert.match(filas[2][3], /^[a-zA-Z0-9]{24}$/, 'tiene clave');
  assert.ok(filas[2][4].endsWith('?c=' + filas[2][3]), 'y su link personal');
  assert.notEqual(filas[2][3], CLAVE_B);
  assert.equal(api.cargarAlumnosDeCarpeta(), 0, 'una segunda vez no repite a nadie');
  assert.equal(filas.length, 3);
});

test('cargar muchos alumnos: claves todas distintas', () => {
  const drive = { archivos: Array.from({ length: 69 }, (_, i) => ({ id: idA(i + 100), titulo: `Alumno Número ${i + 1}` })) };
  const { api, filas } = entorno({ drive });
  assert.equal(api.cargarAlumnosDeCarpeta(), 69);
  const claves = filas.slice(1).map(f => f[3]);
  assert.equal(new Set(claves).size, 69);
  assert.ok(claves.every(c => /^[a-zA-Z0-9]{24}$/.test(c)));
});

// ---- mensajes de WhatsApp ----
test('nombreDePila_ deja el primer nombre con mayúscula inicial', () => {
  const { api } = entorno();
  for (const [n, e] of [['dana montenegro', 'Dana'], ['  BETO   Pérez ', 'Beto'], ['Carla', 'Carla'], ['', '']]) assert.equal(api.nombreDePila_(n), e, n);
});

test('armarMensajes escribe en la columna G el mensaje con el nombre y el link personal de cada alumno que ya tiene clave', () => {
  const { api, filas } = entorno({ alumnos: [
    ['dana montenegro', '', `https://docs.google.com/spreadsheets/d/${idA(1)}/edit`, CLAVE_A, ''],
    ['Beto Pérez', '', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, '', ''],   // todavía sin clave: no hay mensaje
  ] });
  assert.equal(api.armarMensajes(), 1);
  assert.match(filas[1][6], /^Hola Dana! /);
  assert.ok(filas[1][6].includes(`/progreso.html?c=${CLAVE_A}`), 'lleva su link personal');
  assert.ok(!filas[1][6].includes('{nombre}') && !filas[1][6].includes('{link}'), 'no quedan marcas sin completar');
  assert.equal(filas[2][6], '', 'sin clave no hay mensaje');
  assert.equal(filas[0][6], 'Mensaje para WhatsApp');
  assert.ok(filas[1][5] === undefined || filas[1][5] === '', 'la columna F ("Acceso enviado" del script de mails) no se toca');
  const antes = filas[1][6];
  api.armarMensajes();
  assert.equal(filas[1][6], antes, 'ejecutarla de nuevo no cambia nada');
});

test('el mensaje de cada alumno lleva solo su propio link', () => {
  const { api, filas } = entorno({ alumnos: [['Ana', '', `https://docs.google.com/spreadsheets/d/${idA(1)}/edit`, CLAVE_A, ''], ['Beto', '', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, CLAVE_B, '']] });
  api.armarMensajes();
  assert.ok(filas[1][6].includes(CLAVE_A) && !filas[1][6].includes(CLAVE_B));
  assert.ok(filas[2][6].includes(CLAVE_B) && !filas[2][6].includes(CLAVE_A));
});

test('armarMensajes no pisa la columna F ("Acceso enviado") del script de mails', () => {
  const fecha = new Date(2026, 9, 20);
  const { api, filas } = entorno({ alumnos: [['Ana', 'ana@ejemplo.com', `https://docs.google.com/spreadsheets/d/${idA(1)}/edit`, CLAVE_A, '', fecha]] });
  api.armarMensajes();
  assert.equal(filas[1][5], fecha, 'la fecha de envío sigue ahí');
  assert.match(filas[1][6], /^Hola Ana! /);
});

// ---- membresía ----
const finanzas = (...pestanias) => planilla(pestanias.map((filas, i) => hoja(`Mes${i}`, [['Fecha ', 'Alumno ', 'Servicio ', 'Monto ', 'Total '], ...filas])));

test('las fechas de los pagos se entienden en los formatos de la planilla', () => {
  const { api } = entorno();
  for (const [v, e] of [['02/10/26', '2026-10-02'], ['2/10/2026', '2026-10-02'], [' 31/12/25 ', '2025-12-31'], [new Date(2026, 9, 2), '2026-10-02'], ['30/02/26', ''], ['', ''], ['hola', ''], [null, ''], [5, ''], ['2026-10-02', '']])
    assert.equal(api.fechaDePago_(v), e, String(v));
});

test('el último pago de cada nombre, juntando todas las pestañas, sin tildes ni mayúsculas ni espacios de más', () => {
  const { api } = entorno();
  const pagos = {};
  api.sumarPagos_([['Fecha ', 'Alumno '], ['01/09/26', 'Dafne Coronel '], ['02/09/26', 'Maximiliano Chacón ']], pagos);
  api.sumarPagos_([['01/10/26', ' dafne   CORONEL'], ['03/10/26', 'Karina González'], ['', 'Sin Fecha'], ['05/10/26', '']], pagos);
  assert.deepEqual(JSON.parse(JSON.stringify(pagos)), { 'dafne coronel': '2026-10-01', 'maximiliano chacon': '2026-09-02', 'karina gonzalez': '2026-10-03' });
});

test('el vencimiento es el último pago más 30 días; sin pago o si no abona, null', () => {
  const { api } = entorno();
  const pagos = { 'dana montenegro': '2026-10-02' };
  assert.deepEqual(JSON.parse(JSON.stringify(api.membresiaDe_('Dana  Montenegro', ID_A, pagos, []))), { vence: '2026-11-01' });
  assert.equal(api.membresiaDe_('Beto Pérez', ID_B, pagos, []), null, 'sin ningún pago con su nombre no se muestra nada');
  assert.equal(api.membresiaDe_('Dana Montenegro', ID_A, pagos, [ID_A]), null, 'en la subcarpeta de quienes no abonan');
  assert.deepEqual(JSON.parse(JSON.stringify(api.membresiaDe_('Dana Montenegro', ID_B, { 'dana montenegro': '2026-12-15' }, [ID_A]))), { vence: '2027-01-14' }, 'cruza el cambio de año');
});

test('la respuesta del dashboard trae solo la fecha de vencimiento de ESE alumno, sin montos ni fechas de pago', () => {
  const fin = finanzas([['02/10/26', 'Ana', 'PE', '60.000,00 €'], ['03/10/26', 'Beto', 'PL', '45.000,00 €']]);
  const { get } = entorno({ alumnos, planillas: { ...planillas, [ID_FINANZAS]: fin } });
  const a = get({ accion: 'progreso', clave: CLAVE_A });
  assert.deepEqual(a.membresia, { vence: '2026-11-01' });
  const b = get({ accion: 'progreso', clave: CLAVE_B });
  assert.deepEqual(b.membresia, { vence: '2026-11-02' });
  const texto = JSON.stringify(a);
  assert.ok(!texto.includes('60.000') && !texto.includes('45.000') && !texto.includes('2026-10-02') && !texto.includes('Beto'), 'ni montos, ni la fecha de pago, ni nada de otro alumno');
});

test('quien está en la subcarpeta de los que no abonan no recibe membresía', () => {
  const fin = finanzas([['02/10/26', 'Ana', 'PE', '60.000,00 €'], ['03/10/26', 'Beto', 'PL', '45.000,00 €']]);
  const drive = { archivos: [], carpetas: [{ nombre: 'Alumnos que no abonan', archivos: [{ id: ID_B, titulo: 'Beto' }] }, { nombre: 'Otra carpeta', archivos: [{ id: ID_A, titulo: 'Ana' }] }] };
  const { get } = entorno({ alumnos, drive, planillas: { ...planillas, [ID_FINANZAS]: fin } });
  assert.deepEqual(get({ accion: 'progreso', clave: CLAVE_A }).membresia, { vence: '2026-11-01' }, 'una carpeta con otro nombre no cuenta');
  assert.equal(get({ accion: 'progreso', clave: CLAVE_B }).membresia, null);
});

test('si las finanzas no se pueden leer, el dashboard igual carga y no muestra membresía', () => {
  const { get } = entorno({ alumnos, planillas });   // no hay planilla de finanzas
  const a = get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(a.ok, true);
  assert.equal(a.membresia, null);
});

test('controlarPagos separa al día, por vencer, vencidos, los que no abonan y los que no tienen pago, con un parecido sugerido', () => {
  const fin = finanzas([['10/10/26', 'Ana Gómez', 'PE', '1'], ['01/09/26', 'Cora Díaz', 'PE', '1'], ['14/09/26', 'Eva Pérez', 'PE', '1'], ['20/09/26', 'Beto Luis Pérez', 'PE', '1']]);
  const al = [['Ana Gómez', '', `https://docs.google.com/spreadsheets/d/${idA(1)}/edit`, CLAVE_A, ''],
    ['Cora Díaz', '', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, CLAVE_B, ''],
    ['Eva Pérez', '', `https://docs.google.com/spreadsheets/d/${idA(3)}/edit`, 'c3', ''],
    ['Beto Pérez', '', `https://docs.google.com/spreadsheets/d/${idA(4)}/edit`, 'c4', ''],
    ['Dora Sin Pago', '', `https://docs.google.com/spreadsheets/d/${idA(5)}/edit`, 'c5', ''],
    ['Nico Exento', '', `https://docs.google.com/spreadsheets/d/${idA(6)}/edit`, 'c6', '']];
  const drive = { carpetas: [{ nombre: 'Alumnos que no abonan', archivos: [{ id: idA(6), titulo: 'Nico Exento' }] }] };
  const { api } = entorno({ alumnos: al, drive, planillas: { [ID_FINANZAS]: fin } });
  const t = Array.from(api.controlarPagos('2026-10-14')).join('\n');
  assert.match(t, /AL DÍA \(1\)/, 'Ana: pagó el 10/10, quedan 26 días');
  assert.match(t, /POR VENCER.*\(1\): Eva Pérez \(quedan 0 días\)/, 'Eva pagó el 14/09: vence hoy');
  assert.match(t, /VENCIDOS \(1\): Cora Díaz \(venció hace 13 días\)/, 'Cora pagó el 01/09: venció el 01/10');
  assert.match(t, /NO ABONAN.*\(1\): Nico Exento/);
  assert.match(t, /SIN PAGO ENCONTRADO \(2\).*Beto Pérez \(¿será "beto luis perez" en finanzas\?\).*Dora Sin Pago/, 'sugiere el parecido');
});

test('la subcarpeta de quienes no abonan puede llamarse "Alumnos becados" o "Alumnos que no abonan", sin importar mayúsculas ni tildes', () => {
  const fin = finanzas([['02/10/26', 'Ana', 'PE', '1'], ['03/10/26', 'Beto', 'PL', '1']]);
  for (const nombre of ['Alumnos becados', 'alumnos BECADOS', 'Alumnos que no abonan', ' Alumnos  Becados ']) {
    const drive = { carpetas: [{ nombre, archivos: [{ id: ID_B, titulo: 'Beto' }] }] };
    const { get } = entorno({ alumnos, drive, planillas: { ...planillas, [ID_FINANZAS]: fin } });
    assert.equal(get({ accion: 'progreso', clave: CLAVE_B }).membresia, null, nombre);
    assert.deepEqual(get({ accion: 'progreso', clave: CLAVE_A }).membresia, { vence: '2026-11-01' }, nombre);
  }
  const drive = { carpetas: [{ nombre: 'Alumnos viejos', archivos: [{ id: ID_B, titulo: 'Beto' }] }] };
  const { get } = entorno({ alumnos, drive, planillas: { ...planillas, [ID_FINANZAS]: fin } });
  assert.notEqual(get({ accion: 'progreso', clave: CLAVE_B }).membresia, null, 'una carpeta con otro nombre no cuenta');
});

test('los nombres parecidos de finanzas incluyen errores de tipeo (una letra de más o de menos) y nombres incompletos', () => {
  const { api } = entorno();
  const pagos = { 'fabriccio bonetti': '2026-10-13', 'marinela coggiola': '2026-10-19', 'mike zacarias': '2026-10-10', 'dana fischer': '2026-10-23', 'ana gomez': '2026-10-01' };
  assert.equal(api.distancia_('fabricio', 'fabriccio'), 1);
  assert.equal(api.distancia_('', 'abc'), 3);
  assert.deepEqual(Array.from(api.nombresParecidos_('Fabricio Bonetti', pagos)), ['fabriccio bonetti']);
  assert.deepEqual(Array.from(api.nombresParecidos_('Marianela Coggiolla', pagos)), ['marinela coggiola']);
  assert.deepEqual(Array.from(api.nombresParecidos_('Mike Sacarías', pagos)), ['mike zacarias']);
  assert.deepEqual(Array.from(api.nombresParecidos_('Dana', pagos)), ['dana fischer'], 'nombre incompleto');
  assert.deepEqual(Array.from(api.nombresParecidos_('Otra Persona', pagos)), []);
});

// ---- nombres: tolerancia a tildes, apodos, apóstrofes y errores de tipeo ----
test('claveAlumno_ ignora tildes, apóstrofes, acentos sueltos y el apodo entre comillas', () => {
  const { api } = entorno();
  const k = api.claveAlumno_;
  assert.equal(k('Pelado D´Alessandro'), k('Pelado D`Alessandro'));
  assert.equal(k('Pelado D´Alessandro'), 'pelado dalessandro');
  assert.equal(k('Eliel "Toto" Garnero'), k('Eliel Garnero'));
  assert.equal(k('Eliel “Toto” Garnero'), 'eliel garnero');
  assert.equal(k('  María   Belén  MILESSI '), k('Maria Belen Milessi'));
  assert.equal(k(null), '');
});

test('el pago se encuentra aunque el nombre tenga UNA letra de diferencia, si es la única candidata y no es de otro alumno', () => {
  const { api } = entorno();
  const pagos = { 'fabriccio bonetti': '2026-10-13', 'marinela coggiola': '2026-10-19', 'romina schmidt': '2026-10-11', 'dana fischer': '2026-10-23', 'dana fisher': '2026-10-01' };
  const todos = ['Fabricio Bonetti', 'Marianela Coggiola', 'Romina Schmitd', 'Dana Fischer', 'Ana'];
  const f = n => { const r = api.pagoDe_(n, pagos, todos); return r && JSON.parse(JSON.stringify(r)); };
  assert.deepEqual(f('Fabricio Bonetti'), { fecha: '2026-10-13', aproximado: 'fabriccio bonetti' });
  assert.deepEqual(f('Marianela Coggiola'), { fecha: '2026-10-19', aproximado: 'marinela coggiola' });
  assert.equal(f('Romina Schmitd'), null, 'dos letras de diferencia: no se asume (se avisa en controlarPagos)');
  assert.deepEqual(f('Dana Fischer'), { fecha: '2026-10-23', aproximado: '' }, 'el exacto siempre gana');
  assert.equal(f('Ana'), null, 'nombres muy cortos no se aproximan');
  assert.equal(api.pagoDe_('Dana Fisher', { 'dana fischer': '2026-10-23' }, ['Dana Fisher', 'Dana Fischer']), null, 'finanzas tiene el nombre de OTRO alumno: no se le asigna');
});

test('dos candidatas parecidas: no se adivina', () => {
  const { api } = entorno();
  const pagos = { 'carlos pereyra': '2026-10-01', 'carlos pereira': '2026-10-02' };
  assert.equal(api.pagoDe_('Carlos Perera', pagos, ['Carlos Perera']), null);
});

test('la membresía se calcula con el nombre aproximado y el pago más reciente', () => {
  const fin = finanzas([['13/10/26', 'Fabriccio Bonetti', 'PE', '1']], [['12/08/26', 'Fabriccio Bonetti', 'PE', '1']]);
  const { get } = entorno({ alumnos: [['Fabricio Bonetti', '', `https://docs.google.com/spreadsheets/d/${ID_A}/edit`, CLAVE_A, '']], planillas: { ...planillas, [ID_FINANZAS]: fin } });
  assert.deepEqual(get({ accion: 'progreso', clave: CLAVE_A }).membresia, { vence: '2026-11-12' });
});

test('un pago nuevo se ve en el dashboard en menos de 6 minutos, aunque la respuesta del alumno esté guardada', () => {
  const encabezado = ['Fecha ', 'Alumno ', 'Servicio ', 'Monto ', 'Total '];
  const hojasFin = [hoja('Mes0', [encabezado, ['02/10/26', 'Ana', 'PE', '1']])];
  const { get, reloj } = entorno({ alumnos: [['Ana', '', `https://docs.google.com/spreadsheets/d/${ID_A}/edit`, CLAVE_A, '']], planillas: { ...planillas, [ID_FINANZAS]: planilla(hojasFin) } });
  const antes = get({ accion: 'progreso', clave: CLAVE_A }).membresia;
  assert.deepEqual(antes, { vence: '2026-11-01' });
  hojasFin[0] = hoja('Mes0', [encabezado, ['02/10/26', 'Ana', 'PE', '1'], ['04/11/26', 'Ana', 'PE', '1']]);
  reloj.t += 6 * 60 * 1000;
  assert.deepEqual(get({ accion: 'progreso', clave: CLAVE_A }).membresia, { vence: '2026-12-04' });
});

test('controlarPagos distingue las coincidencias aproximadas y sugiere para los que difieren en más letras', () => {
  const fin = finanzas([['13/10/26', 'Fabriccio Bonetti', 'PE', '1'], ['11/10/26', 'Romina Schmidt', 'PE', '1'], ['10/10/26', 'Ana Gómez', 'PE', '1']]);
  const al = [['Fabricio Bonetti', '', `https://docs.google.com/spreadsheets/d/${idA(1)}/edit`, CLAVE_A, ''], ['Romina Schmitd', '', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, CLAVE_B, ''], ['Ana Gómez', '', `https://docs.google.com/spreadsheets/d/${idA(3)}/edit`, 'c3', '']];
  const { api } = entorno({ alumnos: al, planillas: { [ID_FINANZAS]: fin } });
  const t = Array.from(api.controlarPagos('2026-10-14')).join('\n');
  assert.match(t, /COINCIDENCIA APROXIMADA.*\(1\).*Fabricio Bonetti ≈ "fabriccio bonetti"/);
  assert.match(t, /AL DÍA \(2\)/, 'Ana y Fabricio (por aproximado)');
  assert.match(t, /SIN PAGO ENCONTRADO \(1\).*Romina Schmitd \(¿será "romina schmidt" en finanzas\?\)/);
});

// ---- nombres de la pestaña contra los títulos de las planillas ----
test('revisarNombres muestra cuáles difieren del título de su planilla y actualizarNombres los corrige sin tocar el resto', () => {
  const al = [['Meli Mercado', '', `https://docs.google.com/spreadsheets/d/${idA(1)}/edit`, CLAVE_A, ''],
    ['Xavier Loza', '', `https://docs.google.com/spreadsheets/d/${idA(2)}/edit`, CLAVE_B, ''],
    ['Eliel "Toto" Garnero', '', `https://docs.google.com/spreadsheets/d/${idA(3)}/edit`, 'c3', ''],
    ['Ana Gómez', '', `https://docs.google.com/spreadsheets/d/${idA(4)}/edit`, 'c4', ''],
    ['Sin Acceso', '', `https://docs.google.com/spreadsheets/d/${idA(5)}/edit`, 'c5', '']];
  const titulos = { [idA(1)]: 'Melina Mercado', [idA(2)]: 'Planilla Xavier Ortiz', [idA(3)]: 'Eliel Garnero', [idA(4)]: 'Ana Gómez', };
  const { api, filas } = entorno({ alumnos: al, titulos });
  const cambios = Array.from(api.revisarNombres(), c => [c.antes, c.despues]);
  assert.deepEqual(cambios, [['Meli Mercado', 'Melina Mercado'], ['Xavier Loza', 'Xavier Ortiz']], 'el apodo entre comillas no cuenta como diferencia; sin acceso se saltea; Ana coincide');
  assert.equal(JSON.stringify(filas), JSON.stringify(filas), 'sin escribir');
  assert.equal(filas[1][0], 'Meli Mercado', 'revisar no escribe');
  assert.equal(api.actualizarNombres(), 2);
  assert.deepEqual([filas[1][0], filas[2][0], filas[3][0], filas[4][0]], ['Melina Mercado', 'Xavier Ortiz', 'Eliel "Toto" Garnero', 'Ana Gómez']);
});

// ---- cambio de rutinas ----
const EJ_A = ['Hip Trust C/B', 'Press Arnold C/M', 'Isquios C/M', 'Peso Muerto C/B', 'Pull Over', 'Sentadilla Lateral', 'Gluteos En Polea', 'Biceps C/M'];
const EJ_B = ['Sentadilla C/B', 'Remo Invertido', 'Sentadilla Bulgara', 'Squat Sumo', 'Press plano', 'Zercher', 'Copa Talones', 'Triceps Polea'];
const semanaRutina = (n, ejercicios) => semana(n, ejercicios.map(e => fila(e, 3, 10)));
const rutinasDe = (...semanas) => planilla(semanas);

test('ejerciciosDeSemana_ toma la columna de ejercicios y deja afuera los títulos de día, vacíos y repetidos', () => {
  const { api } = entorno();
  const ej = api.ejerciciosDeSemana_([['Ejercicios '], ['DÍA 1 '], [''], ['Hip Trust C/B'], ['Hip Trust C/B '], ['Sentadilla Búlgara'], ['DÍA 2']]);
  assert.deepEqual(Array.from(ej).sort(), ['hip trust c/b', 'sentadilla bulgara']);
});

test('cuenta las semanas seguidas con la misma rutina y corta donde cambian los ejercicios', () => {
  const { api } = entorno();
  const S = (n, lista) => ({ n, ejercicios: new Set(lista.map(x => x.toLowerCase())) });
  const r = api.semanasConRutina_([S(40, EJ_A), S(39, EJ_A), S(38, EJ_A), S(37, EJ_A), S(36, EJ_B), S(35, EJ_B)]);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { cantidad: 4, desde: 37, ultima: 40 });
  const cambioChico = api.semanasConRutina_([S(3, EJ_A), S(2, [...EJ_A.slice(0, 6), 'Otro 1', 'Otro 2']), S(1, EJ_A)]);
  assert.equal(cambioChico.cantidad, 3, 'cambiar 2 de 8 ejercicios sigue siendo la misma rutina');
  assert.equal(api.semanasConRutina_([S(3, EJ_B), S(2, EJ_A)]).cantidad, 1);
  assert.equal(api.semanasConRutina_([S(5, []), S(4, EJ_A), S(3, EJ_A)]).ultima, 4, 'una pestaña vacía no cuenta');
  assert.equal(api.semanasConRutina_([S(5, [])]), null);
});

test('el estado cambia en la quinta semana: la semana nueva que acabás de crear ya cuenta', () => {
  const { api } = entorno();
  assert.deepEqual([1, 3, 4, 5, 7].map(api.estadoRutina_), ['EN CURSO', 'EN CURSO', 'ÚLTIMA SEMANA', 'CAMBIAR AHORA', 'CAMBIAR AHORA']);
});

test('controlarRutinas arma la hoja con los alumnos que hay que cambiar primero', () => {
  const idN = n => `idRutina${String(n).padStart(24, '0')}`;
  const alum = [['Ana Uno', '', idN(1), 'k1', ''], ['Beto Dos', '', idN(2), 'k2', ''], ['Cora Tres', '', idN(3), 'k3', ''], ['Dani Sin', '', idN(4), 'k4', '']];
  const hojasJP = {};
  const jp = { getSheetByName: n => hojasJP[n] || null, insertSheet: n => (hojasJP[n] = fakeHojaSalida()) };
  const { api } = entorno({
    alumnos: alum,
    planillas: {
      [idN(1)]: rutinasDe(...[1, 2, 3, 4, 5].map(n => semanaRutina(n, EJ_A))),                                             // 5 semanas iguales
      [idN(2)]: rutinasDe(...[1, 2, 3].map(n => semanaRutina(n, EJ_B)), semanaRutina(4, EJ_A)),                          // cambió la rutina hace 1 semana
      [idN(3)]: rutinasDe(...[1, 2, 3, 4].map(n => semanaRutina(n, EJ_A))),                                              // 4 semanas
      [idN(4)]: rutinasDe(semana(1, [])),                                                                                // sin ejercicios
      [ID_JP]: jp,
    },
  });
  const texto = api.controlarRutinas();
  assert.match(texto, /Cambiar ahora: 1 · Última semana: 1 · En curso: 1/);
  const filas = hojasJP['Cambio de rutinas'].valores;
  assert.deepEqual(filas.slice(0, 4).map(f => [f[0], f[1], f[2]]), [['Alumno', 'Estado', 'Semanas con esta rutina'], ['Ana Uno', 'CAMBIAR AHORA', 5], ['Cora Tres', 'ÚLTIMA SEMANA', 4], ['Beto Dos', 'EN CURSO', 1]]);
  assert.equal(filas[1][5], 'Abrir');
  assert.match(hojasJP['Cambio de rutinas'].enlaces[0].enlace, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/idRutina0+1\/edit$/, 'el link es un enlace de texto, no una fórmula (las fórmulas fallan según el idioma de la planilla)');
  assert.equal(filas[4][1], 'SIN EJERCICIOS');
});

test('si una planilla no se puede leer, el alumno figura igual y el resto sigue', () => {
  const idN = n => `idRutina${String(n).padStart(24, '0')}`;
  const { api } = entorno({ alumnos: [['Ana Uno', '', idN(1), 'k1', ''], ['Beto Dos', '', idN(2), 'k2', '']], planillas: { [idN(2)]: rutinasDe(...[1, 2, 3].map(n => semanaRutina(n, EJ_A))) } });
  const { filas } = api.analizarRutinas_();
  assert.deepEqual(Array.from(filas, f => [f.nombre, f.estado]).sort(), [['Ana Uno', 'NO SE PUDO LEER'], ['Beto Dos', 'EN CURSO']]);
});

function fakeHojaSalida() {
  const h = { valores: [], clear() { h.valores = []; }, setFrozenRows() {}, getRange: (f, c, nf, nc) => ({
    setValues(v) { v.forEach((fila, i) => { h.valores[f - 1 + i] = fila.slice(); }); return this; },
    setRichTextValues(v) { h.enlaces = v.map(f => f[0]); return this; },
    setBackgrounds() { return this; }, setFontWeight() { return this; }, setBackground() { return this; },
  }) };
  return h;
}


// ---- próximos turnos ----
const RESERVAS_ENC = ['ID', 'Fecha', 'Hora', 'Lugares', 'Nombre', 'Apellido', 'Email', 'Estado', 'Creada', 'Token'];
const reserva = (id, fecha, hora, nombre, apellido, email, estado = 'Confirmada', lugares = 1) => [id, fecha, hora, lugares, nombre, apellido, email, estado, '', 'a'.repeat(31) + id.slice(-1).toLowerCase()];

test('turnos pendientes: solo confirmados y desde una hora antes de ahora; acepta texto, apóstrofe y celdas de fecha', () => {
  const { api } = entorno();
  const filas = [RESERVAS_ENC,
    reserva('AAAAAAA1', '2026-10-14', '09:00', 'Ana', 'Paz', 'ana@x.com'),          // ya pasó
    reserva('AAAAAAA2', '2026-10-14', '18:00', 'Ana', 'Paz', 'ana@x.com'),          // hoy, todavía no
    reserva('AAAAAAA3', '2026-10-15', '8:00', 'Ana', 'Paz', 'ANA@x.com'),           // hora sin cero, mail en mayúsculas
    reserva('AAAAAAA4', '2026-10-16', '10:00', 'Ana', 'Paz', 'ana@x.com', 'Cancelada'),
    reserva('aaaaaaa5', "'2026-10-17", "'19:30", "'Ana", 'Paz', 'ana@x.com'),
  ];
  const r = api.reservasPendientes_(filas, '2026-10-14 17:00');
  assert.deepEqual(Array.from(r, x => [x.id, x.fecha, x.hora, x.email]), [
    ['AAAAAAA2', '2026-10-14', '18:00', 'ana@x.com'], ['AAAAAAA3', '2026-10-15', '08:00', 'ana@x.com'], ['AAAAAAA5', '2026-10-17', '19:30', 'ana@x.com']]);
});

test('turnos de un alumno: por email o por nombre y apellido, ordenados, sin los de otros', () => {
  const { api } = entorno();
  const reservas = api.reservasPendientes_([RESERVAS_ENC,
    reserva('BBBBBBB1', '2026-10-20', '18:00', 'Dana', 'Montenegro', 'otro@mail.com'),   // otro mail, mismo nombre
    reserva('BBBBBBB2', '2026-10-16', '09:00', 'Dani', 'M', 'dana@x.com'),               // su mail
    reserva('BBBBBBB3', '2026-10-17', '09:00', 'Ana', 'Paz', 'ana@x.com', 'Confirmada', 2),
  ], '2026-10-14 00:00');
  const t = api.turnosDelAlumno_(reservas, { nombre: 'Dana Montenegro', email: 'dana@x.com' });
  assert.deepEqual(JSON.parse(JSON.stringify(t)), [
    { fecha: '2026-10-16', hora: '09:00', lugares: 1, id: 'BBBBBBB2', token: 'a'.repeat(31) + '2' },
    { fecha: '2026-10-20', hora: '18:00', lugares: 1, id: 'BBBBBBB1', token: 'a'.repeat(31) + '1' }]);
  assert.equal(api.turnosDelAlumno_(reservas, { nombre: 'Pedro Gil', email: '' }).length, 0);
});

test('el dashboard trae los turnos del alumno en cada visita; si la planilla de turnos falla, turnos es null', () => {
  const alumnos = [['Dana Montenegro', 'dana@x.com', ID_A, CLAVE_A, '']];
  const filas = [RESERVAS_ENC, reserva('CCCCCCC1', '2099-01-05', '10:00', 'Dana', 'Montenegro', 'dana@x.com')];
  const turnos = { getSheetByName: n => (n === 'Reservas' ? { getDataRange: () => ({ getValues: () => filas }) } : null) };
  const conTurnos = entorno({ alumnos, planillas: { [ID_A]: planilla([semana(1, [fila('Sentadilla', 1, 5, 100)])]), [ID_TURNOS]: turnos } });
  const r = conTurnos.get({ accion: 'progreso', clave: CLAVE_A });
  assert.equal(r.ok, true);
  assert.deepEqual(r.turnos.map(t => [t.id, t.fecha, t.hora]), [['CCCCCCC1', '2099-01-05', '10:00']]);
  const r2 = conTurnos.get({ accion: 'progreso', clave: CLAVE_A });   // respuesta guardada: los turnos igual vienen
  assert.equal(r2.turnos.length, 1);
  const sinTurnos = entorno({ alumnos, planillas: { [ID_A]: planilla([semana(1, [fila('Sentadilla', 1, 5, 100)])]) } });
  assert.equal(sinTurnos.get({ accion: 'progreso', clave: CLAVE_A }).turnos, null);
});

test('turnos que sacó el entrenador con su mail: solo cuentan por nombre; "Juan Gomez" es "Juan Pablo Gomez"', () => {
  const { api } = entorno();
  const JP = 'jp@x.com';
  const reservas = api.reservasPendientes_([RESERVAS_ENC,
    reserva('DDDDDDD1', '2026-10-20', '18:00', 'Nicolas', 'Fischer', JP),        // lo sacó el entrenador para otro
    reserva('DDDDDDD2', '2026-10-21', '14:00', 'Juan', 'Gomez', JP),             // el entrenador para sí mismo
    reserva('DDDDDDD3', '2026-10-22', '09:00', 'Nicolás', 'Fischer', 'nico@x.com'),
  ], '2026-10-14 00:00');
  assert.deepEqual(api.turnosDelAlumno_(reservas, { nombre: 'Juan Pablo Gomez', email: JP }, JP).map(t => t.id), ['DDDDDDD2']);
  assert.deepEqual(api.turnosDelAlumno_(reservas, { nombre: 'Nicolás Fischer', email: 'nico@x.com' }, JP).map(t => t.id), ['DDDDDDD1', 'DDDDDDD3']);
  assert.deepEqual(api.turnosDelAlumno_(reservas, { nombre: 'Juan Pablo Piccardo', email: 'jpp@x.com' }, JP).map(t => t.id), []);
});
