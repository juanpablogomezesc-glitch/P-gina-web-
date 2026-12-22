/**
 * Progreso · JP Entrenamiento — script central
 *
 * Lee la planilla de cada alumno (pestañas "Semana N" y calendario "Asistencia AAAA") y le entrega a la página
 * del dashboard solo los datos de ese alumno. Se instala UNA vez; las planillas de los alumnos no llevan código.
 *
 * Cómo se identifica cada alumno: en la pestaña "Alumnos" de esta planilla cada uno tiene una clave secreta
 * (un link personal). Quien no tiene el link no ve nada. No hay datos de nadie en el código.
 *
 * Pegalo en Extensiones > Apps Script de la planilla "Progreso · JP Entrenamiento".
 */

// ====== OPCIONES ======
const PAGINA = 'https://juanpablogomezesc-glitch.github.io/P-gina-web-/progreso.html'; // dónde está el dashboard
// Planilla con todos los ejercicios agrupados por categoría ("A Dashboard Excercise", en Online > Planillas). Solo se lee, nunca se modifica.
// Si queda vacío o no se puede abrir, el dashboard igual funciona: los ejercicios aparecen sin grupo ("Otros").
const CATALOGO_ID = '1s3DHYKr7bAW3KNeRgbyS14mpGr83Hf3ynBZL7cTuszg';
const SEGUNDOS_CATALOGO = 21600;     // el catálogo se vuelve a leer cada 6 horas
const SEGUNDOS_HISTORIAL = 21600;    // las semanas viejas de cada alumno (que ya no cambian) se guardan 6 horas: así "Actualizar" solo relee las últimas semanas
const SEMANAS_RECIENTES = 3;         // estas semanas más nuevas se leen siempre de la planilla (son las que el alumno va completando)
const SEMANAS_MAXIMO = 200;          // tope de pestañas "Semana N" que se leen por alumno
const SEGUNDOS_EN_MEMORIA = 300;     // una consulta repetida en 5 minutos no vuelve a leer la planilla
const SEGUNDOS_MINIMOS_ENTRE_LECTURAS = 30; // el botón "Actualizar" de la página no lee la planilla más de una vez cada 30 segundos
const SEGUNDOS_LISTA_ALUMNOS = 60;   // la lista de alumnos se lee de la planilla a lo sumo una vez por minuto (también es lo que tarda en valer una clave borrada)
// Carpeta de Drive con las planillas de los alumnos activos ("Online"). cargarAlumnosDeCarpeta toma una fila por cada planilla que esté directamente ahí; las subcarpetas no se miran.
const CARPETA_ALUMNOS_ID = '17lWIhOvGDypNwmQAnff6BNE4ufhtGeYQ';
// Planillas de la carpeta que NO son de un alumno (por el nombre): se saltean. Agregá palabras si hace falta.
const NO_SON_ALUMNOS = /dashboard|excercise|exercise|ejercicios|progreso|modelo|plantilla|copia de|^juan pablo g[oó]mez|catalogo|catálogo/i;
// Mensaje de WhatsApp para cada alumno (armarMensajes lo escribe en la columna G de "Alumnos"; la F es "Acceso enviado", del script de accesos por mail). {nombre} y {link} se completan solos.
const MENSAJE_WHATSAPP = 'Hola {nombre}! Ya tenés tu panel personal: ahí ves tu progreso en cada ejercicio, tus récords, tu rutina, tus turnos y el estado de tu membresía.\n\nEntrá desde acá: {link}\n\nGuardalo en el celular: abrilo, tocá Compartir y elegí "Añadir a pantalla de inicio", así te queda como una app. Es solo tuyo, no lo compartas.\n\nCualquier duda me escribís.';
// Membresía: la planilla "A Finanzas Entrenamiento Personal" (una pestaña por mes: Fecha | Alumno | Servicio | Monto). Solo se lee.
// Cada pago cubre DIAS_MEMBRESIA días. A los alumnos cuya planilla esté en la subcarpeta CARPETAS_NO_ABONAN (dentro de la carpeta de alumnos)
// no se les muestra nada: no abonan. Al dashboard solo llega la fecha de vencimiento, nunca los montos.
const FINANZAS_ID = '1wQKjfoI9KglNirjvoeCuVIzbYB01d5u4RSoBthHcGFM';
const CARPETAS_NO_ABONAN = ['Alumnos becados', 'Alumnos que no abonan']; // nombres válidos de esa subcarpeta (da igual mayúsculas y tildes)
const DIAS_MEMBRESIA = 30;
const SEGUNDOS_PAGOS = 300;          // los pagos y la lista de quienes no abonan se releen cada 5 minutos
const PLANILLA_JP_ID = '1u6rp_PwKUNYy-yCtVPYxuPjYEC6gEmhYucfauLoBwAE'; // tu planilla "Juan Pablo Gomez": ahí se arma la hoja "Cambio de rutinas"
const TURNOS_ID = '1RUxHlU5JvFgiEjWQp2R7mUrgduYy5JckE0_xWM5ZNhQ'; // la planilla "Turnos · JP Entrenamiento": de ahí salen los próximos turnos de cada alumno
const SEGUNDOS_TURNOS = 60;          // las reservas se releen a lo sumo una vez por minuto (un turno recién sacado aparece en el dashboard en menos de un minuto)
const RUTINA_SEMANAS = 4;            // cada cuántas semanas cambiás la rutina
const SEMANAS_RUTINA_LEIDAS = 8;     // cuántas pestañas "Semana N" (las más nuevas) se miran por alumno
const RUTINA_PARECIDA = 0.6;         // dos semanas son "la misma rutina" si comparten al menos este porcentaje de ejercicios (0 a 1)
const LINK_PARA_MEDIR = '';          // solo para medirTiempos: el link de la planilla que querés medir
// ======================

const HOJA_ALUMNOS = 'Alumnos';
const COLUMNAS_ALUMNOS = ['Nombre', 'Email', 'Planilla (link o ID)', 'Clave', 'Link del dashboard'];
const LETRAS_CLAVE = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LARGO_CLAVE = 24;

// ---------- Lectura de las pestañas (funciones puras, probadas aparte) ----------

const COL_ = { tilde: 2, ejercicio: 3, series: 6, reps: 7, kg0: 8, kgN: 10 };

const limpiarNombre_ = t => String(t).replace(/\s+/g, ' ').trim();
const numero_ = v => (typeof v === 'number' && isFinite(v) ? v : null);
// COPIA de clave en progreso/calculos.js: tienen que dar siempre lo mismo (lo comprueba una prueba).
const claveNombre_ = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Las columnas del catálogo se agrupan en solo tres grupos para el dashboard: "Tren superior", "Tren inferior" y "Core".
 * Se decide por el título de la columna: *_Tren_Superior → superior; Core_*, Dead_Bug, TGU y Med Ball → core;
 * Piernas_*, Iso_Push, Derivados_OLY, Activadores y PLYO_* → inferior. Una columna nueva que no encaje queda en "Otros".
 */
function grupoDeCategoria_(titulo) {
  const t = titulo == null ? '' : claveNombre_(titulo).replace(/\s+/g, '_');
  if (!t) return '';
  if (/tren_superior/.test(t)) return 'Tren superior';
  if (/^core|^dead_bug|^tgu|^med_ball/.test(t)) return 'Core';
  if (/^piernas|^iso_push|^derivados_oly|^activadores|^plyo/.test(t)) return 'Tren inferior';
  return 'Otros';
}

/** La hoja del catálogo (una categoría por columna, sus ejercicios hacia abajo) → [{ nombre, categoria }] en el orden de la hoja (la categoría es uno de los grupos de grupoDeCategoria_). */
function armarCatalogo_(valores) {
  const lista = [];
  const titulos = valores[0] || [];
  titulos.forEach((titulo, c) => {
    const categoria = grupoDeCategoria_(titulo);
    if (!categoria) return;
    for (let f = 1; f < valores.length; f++) {
      const nombre = limpiarNombre_(valores[f][c] == null ? '' : valores[f][c]);
      if (nombre) lista.push({ nombre, categoria });
    }
  });
  return lista;
}

/**
 * Las pestañas viejas tienen otro orden de columnas: solo se leen las del formato actual.
 * Formato actual = "Ejercicio" en D y "Ser" en G. Los títulos de REP y KG pueden faltar o estar vacíos (hay planillas así:
 * los datos igual están en su lugar). Formato viejo = tiene "Kilogramos" en la columna N.
 */
function esFormatoNuevo_(filas) {
  const f = filas[0] || [];
  const viejo = /^\s*kilo/i.test(String(f[13] == null ? '' : f[13]));
  return /ejercicio/i.test(String(f[3])) && /^\s*ser/i.test(String(f[6])) && !viejo;
}

/** "5" → 5 · "5   C/L" → 5 (por lado) · '30"' / "1`" (tiempo) → null. */
function leerReps_(v) {
  if (numero_(v) !== null) return { reps: v, porLado: false };
  const m = /^\s*(\d+)\s*(C\/L)?\s*$/i.exec(String(v == null ? '' : v));
  return m ? { reps: +m[1], porLado: !!m[2] } : null;
}

/** Una pestaña "Semana N" → una fila por serie realizada: [{ dia, ejercicio, kg, reps }]. */
function leerSemana_(filas) {
  const series = [];
  let dia = 0;
  filas.forEach((fila, i) => {
    if (i === 0) return;
    const nombre = fila[COL_.ejercicio];
    if (nombre === '' || nombre == null) return;
    if (/^D[ÍI]A\s*\d+/i.test(String(nombre).trim())) { dia = +/\d+/.exec(nombre)[0]; return; }
    const n = numero_(fila[COL_.series]);
    const r = leerReps_(fila[COL_.reps]);
    if (!dia || !n || !r) return;
    const kgs = [];
    for (let c = COL_.kg0; c <= COL_.kgN; c++) { const k = numero_(fila[c]); if (k !== null) kgs.push(k); }
    if (!kgs.length) return; // "-" = peso corporal
    for (let s = 0; s < n; s++) series.push({ dia, ejercicio: limpiarNombre_(nombre), kg: kgs[Math.min(s, kgs.length - 1)], reps: r.reps });
  });
  return series;
}

/**
 * Los tildes de día de una pestaña "Semana N": una casilla en la columna C, a la izquierda de cada título "DÍA n".
 * → [{ dia, hecho }]. Solo cuentan los "DÍA n" que tienen casilla: en las semanas anteriores a los tildes nunca se pudo
 * marcar nada, así que no deben figurar como "faltó".
 */
function leerDiasTildados_(filas) {
  const porDia = new Map();
  filas.forEach((fila, i) => {
    if (i === 0) return;
    const m = /^D[ÍI]A\s*(\d+)/i.exec(String(fila[COL_.ejercicio] == null ? '' : fila[COL_.ejercicio]).trim());
    const casilla = fila[COL_.tilde];
    if (!m || (casilla !== true && casilla !== false)) return;
    const dia = +m[1];
    porDia.set(dia, porDia.get(dia) === true || casilla === true);
  });
  return [...porDia.entries()].sort((a, b) => a[0] - b[0]).map(([dia, hecho]) => ({ dia, hecho }));
}

/** Fechas tildadas ('AAAA-MM-DD') de la pestaña del calendario: cada casillero está justo debajo de su fecha. */
function fechasMarcadas_(valores) {
  const fechas = [];
  for (let f = 0; f + 1 < valores.length; f++) {
    for (let c = 0; c < 7; c++) {
      const v = valores[f][c];
      if (v instanceof Date && valores[f + 1][c] === true) {
        fechas.push(`${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`);
      }
    }
  }
  return fechas.sort();
}

/**
 * Objetivo de cada mes: {'2026-10': 12}. Cada mes empieza con un título y, en la fila de abajo, el objetivo en la columna I.
 * El título puede ser un texto ("OCTUBRE 2026") o una fecha mostrada como mes (así quedó en "Control Mensual").
 */
function objetivosMensuales_(valores) {
  const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  const dos = n => String(n).padStart(2, '0');
  const objetivos = {};
  valores.forEach((fila, i) => {
    const titulo = fila[0];
    let mes = null;
    if (titulo instanceof Date) mes = `${titulo.getFullYear()}-${dos(titulo.getMonth() + 1)}`;
    else {
      const m = /^([A-ZÁÉÍÓÚ]+)\s+(\d{4})$/.exec(String(titulo).trim());
      if (m && MESES.indexOf(m[1]) >= 0) mes = `${m[2]}-${dos(MESES.indexOf(m[1]) + 1)}`;
    }
    const meta = valores[i + 1] && numero_(valores[i + 1][8]);
    if (mes && meta > 0) objetivos[mes] = meta;
  });
  return objetivos;
}

// ---------- Lectura de la planilla de un alumno ----------

/** Las pestañas con el calendario de tildes: "Control Mensual" (la que usan los alumnos) o "Asistencia AAAA". No cuenta "Control Mensual (anterior)". */
const esHojaAsistencia_ = nombre => /^\s*(Control Mensual|Asistencia\s+\d{4})\s*$/i.test(String(nombre));

/** Separa las pestañas de una planilla: "Semana N" (de la más nueva a la más vieja) y las del calendario de asistencia. */
function clasificarHojas_(ss) {
  const semanas = [], asistencias = [];
  ss.getSheets().forEach(h => {
    const nombre = h.getName();
    const m = /^Semana\s+(\d+)\s*$/i.exec(nombre);
    if (m) semanas.push({ n: +m[1], hoja: h });
    else if (esHojaAsistencia_(nombre)) asistencias.push(h);
  });
  semanas.sort((a, b) => b.n - a.n);
  return { semanas, asistencias };
}

/** Un historial guardado sirve solo si tiene la forma esperada y es de una semana anterior a la más nueva; si no, se lee todo de nuevo. */
function historiaUsable_(previo, semanas) {
  const ok = previo && Number.isInteger(previo.hasta) && previo.hasta > 0 && semanas.length && previo.hasta < semanas[0].n &&
    Array.isArray(previo.series) && Array.isArray(previo.dias);
  return ok ? previo : null;
}

/**
 * Lee las pestañas "Semana N" desde la más nueva hacia atrás, hasta `corte` (esas ya están guardadas). Suma a `series` y `dias`.
 * Todos los ejercicios con peso; si el ejercicio está en el catálogo se usa su nombre. Los pesos de un "DÍA n" solo cuentan cuando
 * la casilla de ese día está tildada; los días sin casilla (semanas viejas) cuentan siempre.
 * Devuelve el número de la pestaña donde la lectura se cortó por tener el formato viejo (o 0 si no se cortó).
 */
function leerSemanas_(semanas, corte, porClave, series, dias) {
  const vistas = new Set(series.map(x => `${x.semana}|${claveNombre_(x.ejercicio)}|${x.kg}|${x.reps}`));
  for (const s of semanas.slice(0, SEMANAS_MAXIMO)) {
    if (s.n <= corte) break; // las semanas más viejas ya vienen guardadas
    const filas = s.hoja.getRange(1, 1, Math.min(s.hoja.getMaxRows(), 80), 14).getValues();
    if (!esFormatoNuevo_(filas)) return s.n; // desde acá para atrás son pestañas con el formato viejo
    const tildes = leerDiasTildados_(filas);
    tildes.forEach(x => dias.push({ semana: s.n, dia: x.dia, hecho: x.hecho }));
    const hecho = new Map(tildes.map(x => [x.dia, x.hecho]));
    leerSemana_(filas).forEach(x => {
      if (hecho.get(x.dia) === false) return; // el día tiene casilla y todavía no está tildado: lo que se cargó ahí no cuenta (ni como récord)
      const k = claveNombre_(x.ejercicio);
      const marca = `${s.n}|${k}|${x.kg}|${x.reps}`;
      if (vistas.has(marca)) return; // series repetidas (3 × 5 con 80 kg) valen una sola vez: para los gráficos da igual y pesa menos
      vistas.add(marca);
      const enCatalogo = porClave.get(k);
      series.push({ semana: s.n, ejercicio: enCatalogo ? enCatalogo.nombre : x.ejercicio, kg: x.kg, reps: x.reps });
    });
  }
  return 0;
}

/** Fechas tildadas y objetivos mensuales de las pestañas del calendario. */
function leerAsistencia_(hojas) {
  let asistencia = [];
  const objetivos = {};
  hojas.forEach(h => {
    const valores = h.getRange(1, 1, h.getMaxRows(), 9).getValues();
    asistencia = asistencia.concat(fechasMarcadas_(valores));
    Object.assign(objetivos, objetivosMensuales_(valores));
  });
  return { asistencia: asistencia.sort(), objetivos };
}

/**
 * Devuelve { series, categorias, asistencia, objetivos, dias, semanaActual, historia } de una planilla abierta. dias = tildes de día por semana.
 * `catalogo` es la lista de armarCatalogo_. `previo` (opcional) es la `historia` de una lectura anterior: { hasta, series, dias }; esas semanas no se releen.
 * `historia` es lo que conviene guardar para la próxima vez (las semanas ya cerradas), o null si la lectura quedó incompleta y no hay que guardarla.
 * Una semana "cerrada" es una que quedó 3 o más semanas atrás de la última con actividad (pesos o tildes): así una semana de la rutina
 * creada por adelantado y todavía vacía no hace que se guarde como cerrada la semana que está en curso.
 */
function leerPlanilla_(ss, catalogo, previo) {
  const { semanas, asistencias } = clasificarHojas_(ss);
  const semanaActual = semanas.length ? { n: semanas[0].n, gid: gidVisible_(semanas[0].hoja) } : null;
  const porClave = new Map();
  (catalogo || []).forEach(x => { if (!porClave.has(claveNombre_(x.nombre))) porClave.set(claveNombre_(x.nombre), x); });

  const guardada = historiaUsable_(previo, semanas);
  const series = guardada ? guardada.series.slice() : [];
  const dias = guardada ? guardada.dias.slice() : [];
  const cortadaEn = leerSemanas_(semanas, guardada ? guardada.hasta : 0, porClave, series, dias);

  const categorias = {};
  series.forEach(x => { const c = porClave.get(claveNombre_(x.ejercicio)); if (c) categorias[x.ejercicio] = c.categoria; });
  series.sort((a, b) => a.semana - b.semana);
  dias.sort((a, b) => a.semana - b.semana || a.dia - b.dia);

  const ultimaActiva = Math.max(0, ...series.map(x => x.semana), ...dias.map(x => x.semana));
  const hasta = Math.max(0, ultimaActiva - SEMANAS_RECIENTES);
  // Si la lectura se cortó en una semana reciente (por ejemplo, un encabezado roto), lo leído está incompleto: no se guarda.
  // Un corte lejos en el pasado es normal: son las pestañas con el formato viejo.
  const historia = cortadaEn > ultimaActiva - 2 * SEMANAS_RECIENTES ? null : { hasta, series: series.filter(x => x.semana <= hasta), dias: dias.filter(x => x.semana <= hasta) };
  return { series, categorias, ...leerAsistencia_(asistencias), dias, semanaActual, historia };
}

/** Número de pestaña (gid) para abrir directo en ella; si la pestaña está oculta, Google no la muestra, así que no se usa. */
function gidVisible_(hoja) {
  try { return hoja.isSheetHidden() ? null : hoja.getSheetId(); } catch (err) { return null; }
}

/** Dirección de la planilla del alumno, directo en la pestaña de la semana actual. Solo se arma con IDs que pasaron idDePlanilla_. */
function urlRutina_(idPlanilla, gid) {
  return `https://docs.google.com/spreadsheets/d/${idPlanilla}/edit` + (Number.isInteger(gid) && gid >= 0 ? `#gid=${gid}` : '');
}

// ---------- Memoria (CacheService) ----------
// Google guarda hasta 100 KB por valor. Todo lo que se guarda pasa por acá: si no entra o falla, simplemente no se guarda y se lee de nuevo.

function memoriaLeer_(llave) {
  try { const t = CacheService.getScriptCache().get(llave); return t ? JSON.parse(t) : null; } catch (err) { return null; }
}

function memoriaGuardar_(llave, valor, segundos) {
  try { CacheService.getScriptCache().put(llave, JSON.stringify(valor), Math.max(1, Math.floor(segundos))); return true; } catch (err) { Logger.log(`No se pudo guardar en memoria (${llave}): ${err}`); return false; }
}

/** Las series ocupan unos 65 bytes cada una como objetos y unos 12 como listas: así entran 5 veces más datos en los 100 KB. */
function empaquetar_(series, dias) {
  const nombres = [], indice = new Map();
  const s = series.map(x => {
    if (!indice.has(x.ejercicio)) { indice.set(x.ejercicio, nombres.length); nombres.push(x.ejercicio); }
    return [x.semana, indice.get(x.ejercicio), x.kg, x.reps];
  });
  return { n: nombres, s, d: dias.map(x => [x.semana, x.dia, x.hecho ? 1 : 0]) };
}

function desempaquetar_(paq) {
  return {
    series: paq.s.map(([semana, i, kg, reps]) => ({ semana, ejercicio: paq.n[i], kg, reps })),
    dias: paq.d.map(([semana, dia, h]) => ({ semana, dia, hecho: h === 1 })),
  };
}

/** El catálogo de ejercicios, de la planilla CATALOGO_ID. Se guarda 6 horas en memoria; si falla, devuelve [] y todo sigue andando. */
function leerCatalogo_() {
  if (!CATALOGO_ID) return [];
  const guardado = memoriaLeer_('catalogo');
  if (guardado) return guardado;
  try {
    const lista = armarCatalogo_(SpreadsheetApp.openById(CATALOGO_ID).getSheets()[0].getDataRange().getValues());
    memoriaGuardar_('catalogo', lista, SEGUNDOS_CATALOGO);
    return lista;
  } catch (err) {
    Logger.log(`No se pudo leer el catálogo de ejercicios: ${err}`);
    memoriaGuardar_('catalogo', [], 300); // si falla, no insiste en cada consulta
    return [];
  }
}

// ---------- Alumnos, claves y seguridad ----------

const idDePlanilla_ = texto => {
  const t = String(texto || '').trim();
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(t);
  return m ? m[1] : (/^[a-zA-Z0-9_-]{20,}$/.test(t) ? t : '');
};

function claveNueva_() {
  let c = '';
  for (let i = 0; i < LARGO_CLAVE; i++) c += LETRAS_CLAVE.charAt(Math.floor(Math.random() * LETRAS_CLAVE.length));
  return c;
}

/** Crea la pestaña "Alumnos". Se ejecuta una vez. */
function configurar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(HOJA_ALUMNOS);
  if (!hoja) {
    hoja = ss.insertSheet(HOJA_ALUMNOS);
    hoja.getRange(1, 1, 1, COLUMNAS_ALUMNOS.length).setValues([COLUMNAS_ALUMNOS]).setFontWeight('bold').setBackground('#f3f3f3');
    hoja.setColumnWidths(1, 2, 180); hoja.setColumnWidth(3, 320); hoja.setColumnWidth(4, 220); hoja.setColumnWidth(5, 420);
    hoja.setFrozenRows(1);
  }
  ss.toast('Pestaña "Alumnos" lista. Cargá nombre, email y link de la planilla; después ejecutá generarClaves.', 'Progreso', 8);
}

/** Las filas de "Alumnos" como objetos. La planilla puede estar escrita como texto o como link/ficha de Drive: se lee la dirección real. */
function leerAlumnos_(hoja) {
  const ultima = hoja.getLastRow();
  if (ultima < 2) return [];
  const rango = hoja.getRange(2, 1, ultima - 1, COLUMNAS_ALUMNOS.length);
  const datos = rango.getValues();
  const ricos = hoja.getRange(2, 3, ultima - 1, 1).getRichTextValues();
  return datos.map((f, i) => {
    const enlace = ricos[i][0] && ricos[i][0].getLinkUrl ? ricos[i][0].getLinkUrl() : null;
    return { fila: i + 2, nombre: String(f[0]).trim(), email: String(f[1]).trim().toLowerCase(), planilla: idDePlanilla_(enlace) || idDePlanilla_(f[2]), clave: String(f[3]).trim() };
  });
}

/** Les pone clave y link a los alumnos que todavía no tienen, y avisa por qué se salteó cada fila que no pudo. */
function generarClaves() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = ss.getSheetByName(HOJA_ALUMNOS);
  if (!hoja) throw new Error('Primero ejecutá configurar.');
  const alumnos = leerAlumnos_(hoja);
  const usadas = new Set(alumnos.map(a => a.clave).filter(Boolean));
  let nuevas = 0;
  const avisos = [];
  alumnos.forEach(a => {
    if (!a.nombre && !a.planilla && !a.clave) return;                                  // fila vacía
    if (!a.nombre) { avisos.push(`Fila ${a.fila}: falta el nombre.`); return; }
    if (!a.planilla) { avisos.push(`Fila ${a.fila} (${a.nombre}): no reconozco el link de la planilla.`); return; }
    if (a.clave) return;                                                               // ya tiene clave
    let c; do { c = claveNueva_(); } while (usadas.has(c));
    usadas.add(c);
    hoja.getRange(a.fila, 4, 1, 2).setValues([[c, `${PAGINA}?c=${c}`]]);
    nuevas++;
  });
  const resumen = `${nuevas} alumno(s) con link nuevo.` + (avisos.length ? ' ' + avisos.join(' ') : '');
  Logger.log(`${resumen} (${alumnos.length} fila(s) leída(s))`);
  ss.toast(resumen, 'Progreso', 15);
  if (!alumnos.length) ss.toast('No hay filas con datos debajo de los títulos de la pestaña "Alumnos".', 'Progreso', 15);
}

/** Alumnos con clave y planilla válidas. Se guarda un minuto en memoria: así probar claves inventadas casi no cuesta nada. */
function listaAlumnos_() {
  const guardada = memoriaLeer_('alumnos');
  if (guardada) return guardada;
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_ALUMNOS);
  const lista = hoja ? leerAlumnos_(hoja).filter(a => a.clave && a.planilla).map(a => ({ clave: a.clave, nombre: a.nombre, email: a.email, planilla: a.planilla })) : [];
  memoriaGuardar_('alumnos', lista, SEGUNDOS_LISTA_ALUMNOS);
  return lista;
}

function buscarAlumno_(clave) {
  const a = listaAlumnos_().find(x => x.clave === clave);
  return a ? { nombre: a.nombre, email: a.email || '', planilla: a.planilla } : null;
}

// ---------- Carga de alumnos desde la carpeta de Drive ----------

/** "Planilla Dana Montenegro - Online" → "Dana Montenegro" (el primer nombre es lo que se muestra en "Hola, Dana"). */
function nombreDeTitulo_(titulo) {
  const t = limpiarNombre_(titulo).replace(/^(planilla|rutina|plan|entrenamiento)\s*(de\s+)?[-:]?\s*/i, '').replace(/\s*[-–(].*$/, '').trim();
  return t || limpiarNombre_(titulo);
}

/** Las planillas que están directamente en la carpeta (las de las subcarpetas no cuentan: los alumnos activos están en "Online"): [{ id, titulo }]. */
function planillasEnCarpeta_(carpeta) {
  const lista = [];
  const archivos = carpeta.getFilesByType(MimeType.GOOGLE_SHEETS);
  while (archivos.hasNext()) { const f = archivos.next(); lista.push({ id: f.getId(), titulo: f.getName() }); }
  return lista;
}

/** Separa las planillas de la carpeta en: nuevas (alumnos que todavía no están), ya cargadas y salteadas (no son de un alumno). */
function clasificarPlanillas_(planillas, idsCargados, idsPropios) {
  const nuevas = [], yaCargadas = [], salteadas = [], vistos = new Set();
  planillas.forEach(x => {
    if (vistos.has(x.id)) return; // el mismo archivo repetido
    vistos.add(x.id);
    if (idsPropios.has(x.id) || NO_SON_ALUMNOS.test(x.titulo)) salteadas.push(x);
    else if (idsCargados.has(x.id)) yaCargadas.push(x);
    else nuevas.push({ ...x, nombre: nombreDeTitulo_(x.titulo) });
  });
  nuevas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { nuevas, yaCargadas, salteadas };
}

function planillasDeCarpeta_() {
  if (!CARPETA_ALUMNOS_ID) throw new Error('Falta CARPETA_ALUMNOS_ID, arriba, en OPCIONES.');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = ss.getSheetByName(HOJA_ALUMNOS);
  if (!hoja) throw new Error('Primero ejecutá configurar.');
  const cargados = new Set(leerAlumnos_(hoja).map(a => a.planilla).filter(Boolean));
  const propios = new Set([ss.getId(), CATALOGO_ID].filter(Boolean));
  const carpeta = DriveApp.getFolderById(CARPETA_ALUMNOS_ID);
  const planillas = planillasEnCarpeta_(carpeta);
  return { hoja, carpeta: carpeta.getName(), total: planillas.length, ...clasificarPlanillas_(planillas, cargados, propios) };
}

/**
 * PASO 1 (no escribe nada): muestra qué planillas encontró en la carpeta, cuáles carga como alumnos y cuáles saltea.
 * Mirá Ver > Registros de ejecución. Si falta o sobra alguna, corregí NO_SON_ALUMNOS (arriba) y volvé a ejecutarla.
 */
function previsualizarAlumnos() {
  const r = planillasDeCarpeta_();
  const lineas = [
    `CARPETA LEÍDA: "${r.carpeta}" (${r.total} planillas directamente adentro, sin contar subcarpetas)`,
    `A CARGAR (${r.nuevas.length}): ${r.nuevas.map(x => x.nombre).join(' · ') || 'ninguna'}`,
    `YA CARGADAS: ${r.yaCargadas.length}`,
    `SALTEADAS, no son de un alumno (${r.salteadas.length}): ${r.salteadas.map(x => x.titulo).join(' · ') || 'ninguna'}`,
  ];
  Logger.log(lineas.join('\n'));
  return lineas;
}

/**
 * PASO 2: agrega a la pestaña "Alumnos" una fila por cada planilla nueva de la carpeta (nombre y link) y les genera la clave.
 * No toca las filas que ya están ni borra nada. Se puede ejecutar de nuevo cuando sumes un alumno: solo agrega los que faltan.
 */
function cargarAlumnosDeCarpeta() {
  const r = planillasDeCarpeta_();
  if (!r.nuevas.length) { SpreadsheetApp.getActiveSpreadsheet().toast('No hay planillas nuevas en la carpeta.', 'Progreso', 10); Logger.log('No hay planillas nuevas en la carpeta.'); return 0; }
  const filas = r.nuevas.map(x => [x.nombre, '', `https://docs.google.com/spreadsheets/d/${x.id}/edit`, '', '']);
  r.hoja.getRange(r.hoja.getLastRow() + 1, 1, filas.length, COLUMNAS_ALUMNOS.length).setValues(filas);
  Logger.log(`Se agregaron ${filas.length} alumno(s): ${r.nuevas.map(x => x.nombre).join(' · ')}`);
  generarClaves();
  return filas.length;
}

/**
 * Compara el nombre de cada alumno en la pestaña "Alumnos" con el título actual de su planilla en Drive (sin escribir nada).
 * Si cambiaste el título de una planilla, el nombre de la pestaña no se entera: acá ves cuáles difieren.
 */
function revisarNombres() {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_ALUMNOS);
  if (!hoja) throw new Error('Primero ejecutá configurar.');
  const cambios = [];
  leerAlumnos_(hoja).filter(a => a.planilla).forEach(a => {
    let titulo;
    try { titulo = DriveApp.getFileById(a.planilla).getName(); } catch (err) { return; }
    if (NO_SON_ALUMNOS.test(titulo)) return;
    const nuevo = nombreDeTitulo_(titulo);
    if (nuevo && claveAlumno_(nuevo) !== claveAlumno_(a.nombre)) cambios.push({ fila: a.fila, antes: a.nombre, despues: nuevo });
  });
  Logger.log(cambios.length ? `DIFIEREN (${cambios.length}):\n` + cambios.map(c => `Fila ${c.fila}: "${c.antes}" → "${c.despues}"`).join('\n') : 'Todos los nombres coinciden con el título de su planilla.');
  return cambios;
}

/** Pone en la columna A de "Alumnos" el título actual de la planilla de cada alumno, solo donde difiere (mirá antes con revisarNombres). */
function actualizarNombres() {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_ALUMNOS);
  const cambios = revisarNombres();
  cambios.forEach(c => hoja.getRange(c.fila, 1).setValue(c.despues));
  SpreadsheetApp.getActiveSpreadsheet().toast(`${cambios.length} nombre(s) actualizados.`, 'Progreso', 10);
  return cambios.length;
}

// ---------- Mensajes para mandar los links ----------

/** Primer nombre de un alumno, con la primera letra en mayúscula ("dana montenegro" → "Dana"). */
function nombreDePila_(nombre) {
  const p = limpiarNombre_(nombre).split(' ')[0] || '';
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

/**
 * Escribe en la columna G ("Mensaje para WhatsApp") el mensaje de cada alumno que ya tiene su link, listo para copiar y pegar.
 * Se puede ejecutar de nuevo cuando quieras: reescribe la columna G (la F es "Acceso enviado" y no se toca) (cambiá el texto en MENSAJE_WHATSAPP, arriba).
 */
function armarMensajes() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = ss.getSheetByName(HOJA_ALUMNOS);
  if (!hoja) throw new Error('Primero ejecutá configurar.');
  const alumnos = leerAlumnos_(hoja);
  if (!alumnos.length) return 0;
  hoja.getRange(1, 7).setValue('Mensaje para WhatsApp').setFontWeight('bold').setBackground('#f3f3f3');
  const mensajes = alumnos.map(a => [a.nombre && a.clave ? MENSAJE_WHATSAPP.replace('{nombre}', nombreDePila_(a.nombre)).replace('{link}', `${PAGINA}?c=${a.clave}`) : '']);
  hoja.getRange(2, 7, mensajes.length, 1).setValues(mensajes);
  const hechos = mensajes.filter(m => m[0]).length;
  ss.toast(`${hechos} mensaje(s) listos en la columna G.`, 'Progreso', 10);
  Logger.log(`${hechos} mensaje(s) listos en la columna G.`);
  return hechos;
}

// ---------- Membresía ----------

const dosDigitos_ = n => String(n).padStart(2, '0');

/**
 * Para comparar nombres de PERSONAS (finanzas contra la planilla): sin tildes, mayúsculas ni espacios de más, sin apóstrofes ni acentos sueltos
 * (D´Alessandro = D`Alessandro) y sin el apodo entre comillas (Eliel "Toto" Garnero = Eliel Garnero).
 */
const claveAlumno_ = t => claveNombre_(String(t == null ? '' : t).replace(/"[^"]*"|“[^”]*”/g, ' ').replace(/[´`'’‘]/g, ''));

/** Fecha de hoy en Argentina, 'AAAA-MM-DD' (el reloj del servidor puede estar en otra zona horaria). */
const hoyArgentina_ = () => Utilities.formatDate(new Date(), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd');

/** Fecha de un pago ('AAAA-MM-DD') desde una celda: una fecha de Sheets o un texto "02/10/26" / "2/10/2026". Si no se entiende, ''. */
function fechaDePago_(valor) {
  if (valor instanceof Date) return isNaN(valor.getTime()) ? '' : `${valor.getFullYear()}-${dosDigitos_(valor.getMonth() + 1)}-${dosDigitos_(valor.getDate())}`;
  const m = /^\s*(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})\s*$/.exec(String(valor == null ? '' : valor));
  if (!m) return '';
  const anio = m[3].length === 2 ? 2000 + +m[3] : +m[3], mes = +m[2], dia = +m[1];
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia ? `${anio}-${dosDigitos_(mes)}-${dosDigitos_(dia)}` : '';
}

/** Suma `dias` a una fecha 'AAAA-MM-DD'. */
const sumarDias_ = (iso, dias) => new Date(new Date(iso + 'T00:00:00Z').getTime() + dias * 86400000).toISOString().slice(0, 10);

/** Las filas de una pestaña de finanzas (Fecha, Alumno, …) → último pago de cada nombre: { 'nombre normalizado': 'AAAA-MM-DD' }. Suma a `pagos`. */
function sumarPagos_(valores, pagos) {
  valores.forEach((fila, i) => {
    if (i === 0 && !fechaDePago_(fila[0])) return; // encabezado
    const fecha = fechaDePago_(fila[0]), nombre = claveAlumno_(fila[1]);
    if (!fecha || !nombre) return;
    if (!pagos[nombre] || fecha > pagos[nombre]) pagos[nombre] = fecha;
  });
  return pagos;
}

/** El último pago de cada alumno, de todas las pestañas de FINANZAS_ID. Se guarda 5 minutos; si falla, {} y el dashboard simplemente no muestra la membresía. */
function leerPagos_(forzar) {
  if (!FINANZAS_ID) return {};
  const guardado = forzar ? null : memoriaLeer_('pagos');
  if (guardado) return guardado;
  try {
    const pagos = {};
    SpreadsheetApp.openById(FINANZAS_ID).getSheets().forEach(h => {
      const ultima = h.getLastRow();
      if (ultima >= 1) sumarPagos_(h.getRange(1, 1, ultima, 2).getValues(), pagos);
    });
    memoriaGuardar_('pagos', pagos, SEGUNDOS_PAGOS);
    return pagos;
  } catch (err) {
    Logger.log(`No se pudieron leer las finanzas: ${err}`);
    memoriaGuardar_('pagos', {}, 300);
    return {};
  }
}

/** IDs de las planillas que están en la subcarpeta de quienes no abonan (la que se llame como alguno de CARPETAS_NO_ABONAN). Se guarda 5 minutos. */
function idsNoAbonan_(forzar) {
  const guardado = forzar ? null : memoriaLeer_('noabonan');
  if (guardado) return guardado;
  try {
    const ids = [];
    const validos = CARPETAS_NO_ABONAN.map(claveNombre_);
    const subs = DriveApp.getFolderById(CARPETA_ALUMNOS_ID).getFolders();
    while (subs.hasNext()) {
      const sub = subs.next();
      if (validos.indexOf(claveNombre_(sub.getName())) >= 0) planillasEnCarpeta_(sub).forEach(x => ids.push(x.id));
    }
    memoriaGuardar_('noabonan', ids, SEGUNDOS_PAGOS);
    return ids;
  } catch (err) {
    Logger.log(`No se pudo leer la subcarpeta de quienes no abonan: ${err}`);
    return [];
  }
}

/**
 * Último pago de una persona. Primero por nombre exacto (ya normalizado); si no está, por un nombre de finanzas que difiera en UNA sola letra
 * (un error de tipeo), siempre que sea una sola candidata y que ese nombre de finanzas no sea, tal cual, el de otro alumno.
 * Devuelve { fecha, aproximado } o null.
 */
function pagoDe_(nombre, pagos, todosLosNombres) {
  const k = claveAlumno_(nombre);
  if (!k) return null;
  if ((pagos || {})[k]) return { fecha: pagos[k], aproximado: '' };
  if (k.length < 8) return null; // con nombres muy cortos, una letra de diferencia ya podría ser otra persona
  const propios = new Set((todosLosNombres || []).map(claveAlumno_));
  const candidatos = Object.keys(pagos || {}).filter(x => !propios.has(x) && distancia_(k, x) <= 1);
  return candidatos.length === 1 ? { fecha: pagos[candidatos[0]], aproximado: candidatos[0] } : null;
}

/** { vence: 'AAAA-MM-DD' } con el vencimiento de la membresía, o null si no abona o no se encontró ningún pago con su nombre. */
function membresiaDe_(nombre, idPlanilla, pagos, noAbonan, todosLosNombres) {
  if ((noAbonan || []).indexOf(idPlanilla) >= 0) return null;
  const pago = pagoDe_(nombre, pagos, todosLosNombres);
  return pago ? { vence: sumarDias_(pago.fecha, DIAS_MEMBRESIA) } : null;
}

/** Palabras de un nombre sin tildes ni mayúsculas, para sugerir parecidos. */
const palabras_ = t => claveAlumno_(t).split(' ').filter(Boolean);

/** Cuántas letras hay que cambiar, sumar o sacar para pasar de un texto al otro ("fabricio" → "fabriccio" = 1). */
function distancia_(a, b) {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = guardado;
    }
  }
  return fila[b.length];
}

/** Nombres de finanzas que se parecen a `nombre`: les falta o sobra alguna palabra, o tienen un error de tipeo de hasta 2 letras. */
function nombresParecidos_(nombre, pagos) {
  const mias = palabras_(nombre), mio = mias.join(' ');
  return Object.keys(pagos).filter(k => {
    const p = palabras_(k);
    const incluido = mias.length > 0 && (mias.every(w => p.indexOf(w) >= 0) || p.every(w => mias.indexOf(w) >= 0));
    return incluido || distancia_(mio, p.join(' ')) <= 2;
  });
}

/**
 * Para vos: revisa a todos los alumnos de la pestaña "Alumnos" y muestra (Ver > Registros de ejecución) quiénes están al día, por vencer
 * o vencidos, quiénes no abonan y de quiénes NO se encontró ningún pago con su nombre (con un posible parecido para corregir).
 * Ejecutala antes de mandar los accesos: un nombre escrito distinto en finanzas y en la planilla deja sin tarjeta a ese alumno.
 */
function controlarPagos(hoyTexto) {
  const hoy = hoyTexto || hoyArgentina_();
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_ALUMNOS);
  if (!hoja) throw new Error('Primero ejecutá configurar.');
  const pagos = leerPagos_(true), noAbonan = idsNoAbonan_(true);
  const dias = iso => Math.round((new Date(iso + 'T00:00:00Z') - new Date(hoy + 'T00:00:00Z')) / 86400000);
  const alDia = [], porVencer = [], vencidos = [], exentos = [], sinPago = [], aproximados = [];
  const alumnos = leerAlumnos_(hoja).filter(a => a.nombre && a.planilla);
  const nombres = alumnos.map(a => a.nombre);
  alumnos.forEach(a => {
    if (noAbonan.indexOf(a.planilla) >= 0) { exentos.push(a.nombre); return; }
    const pago = pagoDe_(a.nombre, pagos, nombres);
    if (!pago) {
      const parecidos = nombresParecidos_(a.nombre, pagos);
      sinPago.push(a.nombre + (parecidos.length ? ` (¿será "${parecidos.slice(0, 2).join('" o "')}" en finanzas?)` : ''));
      return;
    }
    if (pago.aproximado) aproximados.push(`${a.nombre} ≈ "${pago.aproximado}"`);
    const d = dias(sumarDias_(pago.fecha, DIAS_MEMBRESIA));
    (d < 0 ? vencidos : d <= 5 ? porVencer : alDia).push(`${a.nombre} (${d < 0 ? 'venció hace ' + -d : 'quedan ' + d} días)`);
  });
  const lineas = [
    `AL DÍA (${alDia.length})`,
    `POR VENCER, 5 días o menos (${porVencer.length}): ${porVencer.join(' · ') || 'ninguno'}`,
    `VENCIDOS (${vencidos.length}): ${vencidos.join(' · ') || 'ninguno'}`,
    `NO ABONAN, en la subcarpeta (${exentos.length}): ${exentos.join(' · ') || 'ninguno'}`,
    `COINCIDENCIA APROXIMADA, una letra de diferencia (${aproximados.length}) — funciona, pero conviene escribirlos igual: ${aproximados.join(' · ') || 'ninguna'}`,
    `SIN PAGO ENCONTRADO (${sinPago.length}) — revisá cómo está escrito el nombre: ${sinPago.join(' · ') || 'ninguno'}`,
  ];
  Logger.log(lineas.join('\n'));
  return lineas;
}

// ---------- Cambio de rutinas ----------

const HOJA_RUTINAS = 'Cambio de rutinas';

/** Los ejercicios de una pestaña "Semana N" (columna D, sin los títulos "DÍA n"), sin tildes ni repetidos. */
function ejerciciosDeSemana_(valores) {
  const nombres = new Set();
  valores.forEach((fila, i) => {
    const t = String(fila[0] == null ? '' : fila[0]).trim();
    if (!t || (i === 0 && /ejercicio/i.test(t)) || /^d[ií]a\s*\d/i.test(t)) return;
    nombres.add(claveNombre_(t));
  });
  return nombres;
}

/** Qué parte de los ejercicios comparten dos semanas (0 a 1): los que están en las dos, sobre los que hay en total. */
function parecidoRutina_(a, b) {
  let comunes = 0;
  a.forEach(x => { if (b.has(x)) comunes++; });
  const total = a.size + b.size - comunes;
  return total ? comunes / total : 0;
}

/**
 * Cuántas semanas seguidas lleva el alumno con la misma rutina, contando desde la semana más nueva.
 * `semanas` va de la más nueva a la más vieja: [{ n, ejercicios: Set }]. Las pestañas sin ejercicios no cuentan.
 * Devuelve { cantidad, desde, ultima } o null si no hay ninguna semana con ejercicios.
 */
function semanasConRutina_(semanas) {
  const conEjercicios = semanas.filter(x => x.ejercicios.size);
  if (!conEjercicios.length) return null;
  let cantidad = 1;
  while (cantidad < conEjercicios.length && parecidoRutina_(conEjercicios[cantidad - 1].ejercicios, conEjercicios[cantidad].ejercicios) >= RUTINA_PARECIDA) cantidad++;
  return { cantidad, desde: conEjercicios[cantidad - 1].n, ultima: conEjercicios[0].n };
}

/** El estado de una rutina según cuántas semanas lleva. Se mira después de crear la semana nueva (esa semana ya cuenta). */
function estadoRutina_(cantidad) {
  if (cantidad > RUTINA_SEMANAS) return 'CAMBIAR AHORA';
  if (cantidad === RUTINA_SEMANAS) return 'ÚLTIMA SEMANA';
  return 'EN CURSO';
}

/** Lee cada planilla de alumno (solo las últimas semanas y solo la columna de ejercicios) → una fila por alumno, lo más urgente primero. */
function analizarRutinas_() {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJA_ALUMNOS);
  if (!hoja) throw new Error('Primero ejecutá configurar.');
  const alumnos = leerAlumnos_(hoja).filter(a => a.nombre && a.planilla);
  const inicio = Date.now(), filas = [], pendientes = [];
  alumnos.forEach(a => {
    if (Date.now() - inicio > 270000) { pendientes.push(a.nombre); return; } // Google corta los scripts a los 6 minutos
    try {
      const semanas = clasificarHojas_(SpreadsheetApp.openById(a.planilla)).semanas.slice(0, SEMANAS_RUTINA_LEIDAS).map(x => ({
        n: x.n,
        ejercicios: ejerciciosDeSemana_(x.hoja.getRange(1, 4, Math.max(1, Math.min(x.hoja.getLastRow(), 100)), 1).getValues()),
      }));
      const r = semanasConRutina_(semanas);
      filas.push(r ? { nombre: a.nombre, planilla: a.planilla, estado: estadoRutina_(r.cantidad), cantidad: r.cantidad, desde: r.desde, ultima: r.ultima } : { nombre: a.nombre, planilla: a.planilla, estado: 'SIN EJERCICIOS', cantidad: 0, desde: '', ultima: '' });
    } catch (err) {
      Logger.log(`No se pudo leer la planilla de ${a.nombre}: ${err}`);
      filas.push({ nombre: a.nombre, planilla: a.planilla, estado: 'NO SE PUDO LEER', cantidad: 0, desde: '', ultima: '' });
    }
  });
  const orden = { 'CAMBIAR AHORA': 0, 'ÚLTIMA SEMANA': 1, 'EN CURSO': 2, 'SIN EJERCICIOS': 3, 'NO SE PUDO LEER': 3 };
  filas.sort((x, y) => orden[x.estado] - orden[y.estado] || y.cantidad - x.cantidad || x.nombre.localeCompare(y.nombre));
  return { filas, pendientes };
}

/**
 * Ejecutala los domingos, después de crear la semana nueva: arma la hoja "Cambio de rutinas" en tu planilla "Juan Pablo Gomez"
 * con quién tiene que cambiar la rutina ahora, quién está en su última semana y quién sigue en curso, con el link a cada planilla.
 */
function controlarRutinas() {
  const { filas, pendientes } = analizarRutinas_();
  const ss = SpreadsheetApp.openById(PLANILLA_JP_ID);
  const hoja = ss.getSheetByName(HOJA_RUTINAS) || ss.insertSheet(HOJA_RUTINAS);
  hoja.clear();
  const encabezado = ['Alumno', 'Estado', 'Semanas con esta rutina', 'Rutina desde la semana', 'Semana más nueva', 'Planilla'];
  const datos = filas.map(f => [f.nombre, f.estado, f.cantidad || '', f.desde, f.ultima, 'Abrir']);
  hoja.getRange(1, 1, 1, encabezado.length).setValues([encabezado]).setFontWeight('bold').setBackground('#f3f3f3');
  if (datos.length) {
    hoja.getRange(2, 1, datos.length, encabezado.length).setValues(datos);
    const color = { 'CAMBIAR AHORA': '#f4c7c3', 'ÚLTIMA SEMANA': '#fce8b2', 'EN CURSO': '#ffffff', 'SIN EJERCICIOS': '#eeeeee', 'NO SE PUDO LEER': '#eeeeee' };
    // El link va como texto con enlace (no como fórmula =HYPERLINK): las fórmulas escritas por script dan error según el idioma de la planilla.
    hoja.getRange(2, encabezado.length, datos.length, 1).setRichTextValues(filas.map(f => [SpreadsheetApp.newRichTextValue().setText('Abrir').setLinkUrl(`https://docs.google.com/spreadsheets/d/${f.planilla}/edit`).build()]));
    hoja.getRange(2, 1, datos.length, encabezado.length).setBackgrounds(filas.map(f => encabezado.map(() => color[f.estado])));
  }
  hoja.setFrozenRows(1);
  const cuenta = e => filas.filter(f => f.estado === e).length;
  const resumen = `Cambiar ahora: ${cuenta('CAMBIAR AHORA')} · Última semana: ${cuenta('ÚLTIMA SEMANA')} · En curso: ${cuenta('EN CURSO')}` + (pendientes.length ? ` · SIN REVISAR por falta de tiempo (volvé a ejecutar): ${pendientes.join(', ')}` : '');
  Logger.log(resumen);
  SpreadsheetApp.getActiveSpreadsheet().toast(resumen, 'Rutinas', 15);
  return resumen;
}

// ---------- Web app ----------

const respuesta_ = obj => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);

/** Cuántos segundos pasaron desde que se leyó la planilla (`actualizado` es una fecha ISO; si no se puede saber, se considera vieja). */
function edadEnSegundos_(actualizado) {
  const t = Date.parse(actualizado);
  return isFinite(t) ? Math.max(0, (Date.now() - t) / 1000) : Infinity;
}

const enviar_ = texto => ContentService.createTextOutput(texto).setMimeType(ContentService.MimeType.JSON);

/**
 * La respuesta de un alumno se guarda 5 minutos (`p_`). Además se guardan, por 6 horas contadas desde que se armaron (`h_`),
 * las semanas ya cerradas: así "Actualizar" solo relee las últimas. El vencimiento no se renueva con cada visita: una corrección
 * en una semana vieja de la planilla llega al alumno como máximo 6 horas después.
 */
/** Vencimiento de la membresía de un alumno, calculado en cada visita (no queda en la respuesta guardada) para que un pago nuevo se vea enseguida. */
function membresiaActual_(alumno) {
  return membresiaDe_(alumno.nombre, alumno.planilla, leerPagos_(), idsNoAbonan_(), listaAlumnos_().map(a => a.nombre)); // solo la fecha de vencimiento; null si no abona
}

// ---------- Próximos turnos (de la planilla de turnos) ----------

/** Texto de una celda de la planilla de turnos: la fecha o la hora pueden venir como texto o como fecha de Google. */
function textoTurno_(valor, patron) {
  if (valor instanceof Date) return Utilities.formatDate(valor, 'America/Argentina/Buenos_Aires', patron);
  return String(valor == null ? '' : valor).replace(/^'/, '').trim();
}

/**
 * Turnos confirmados que todavía no pasaron (una clase se sigue mostrando hasta una hora después de empezar), de todos.
 * filas: la pestaña Reservas entera (con encabezado). limite: 'AAAA-MM-DD HH:mm' de hace una hora.
 */
function reservasPendientes_(filas, limite) {
  return (filas || []).slice(1).map(f => {
    const fecha = textoTurno_(f[1], 'yyyy-MM-dd');
    const h = /^(\d{1,2})[:.](\d{2})/.exec(textoTurno_(f[2], 'HH:mm'));
    return {
      id: String(f[0]).trim().toUpperCase(), fecha, hora: h ? `${h[1].padStart(2, '0')}:${h[2]}` : '',
      lugares: Number(f[3]) || 1, nombre: textoTurno_(f[4]), apellido: textoTurno_(f[5]),
      email: textoTurno_(f[6]).toLowerCase(), estado: String(f[7]).trim(), token: String(f[9]).trim(),
    };
  }).filter(r => r.id && r.estado === 'Confirmada' && /^\d{4}-\d{2}-\d{2}$/.test(r.fecha) && r.hora && `${r.fecha} ${r.hora}` >= limite);
}

/** Mismo nombre y apellido: coincide la primera palabra del nombre y la última del apellido ("Juan Gomez" = "Juan Pablo Gomez"). */
function mismaPersona_(nombreReserva, apellidoReserva, nombreAlumno) {
  const r = claveAlumno_(`${nombreReserva} ${apellidoReserva}`).split(' ').filter(Boolean);
  const a = claveAlumno_(nombreAlumno).split(' ').filter(Boolean);
  return r.length >= 2 && a.length >= 2 && r[0] === a[0] && r[r.length - 1] === a[a.length - 1];
}

/**
 * Los turnos de UN alumno: por su email (columna Email de "Alumnos") o por nombre y apellido (si reservó con otro mail).
 * Los turnos que sacaste vos para otros llevan TU mail: esos se reconocen solo por el nombre, nunca por el mail.
 */
function turnosDelAlumno_(reservas, alumno, emailEntrenador) {
  const email = String(alumno.email || '').toLowerCase();
  const entrenador = String(emailEntrenador || '').toLowerCase();
  return reservas
    .filter(r => mismaPersona_(r.nombre, r.apellido, alumno.nombre) || (email && r.email === email && r.email !== entrenador))
    .sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`))
    .slice(0, 10)
    .map(r => ({ fecha: r.fecha, hora: r.hora, lugares: r.lugares, id: r.id, token: r.token })); // id y token: el link para cancelar ese turno
}

/** Próximos turnos del alumno, leídos en cada visita (como la membresía). Si la planilla de turnos no se puede leer, no se muestra nada. */
function turnosDe_(alumno) {
  try {
    let reservas = memoriaLeer_('turnos');
    if (!reservas) {
      const hoja = SpreadsheetApp.openById(TURNOS_ID).getSheetByName('Reservas');
      const limite = Utilities.formatDate(new Date(Date.now() - 3600 * 1000), 'America/Argentina/Buenos_Aires', 'yyyy-MM-dd HH:mm');
      reservas = hoja ? reservasPendientes_(hoja.getDataRange().getValues(), limite) : [];
      memoriaGuardar_('turnos', reservas, SEGUNDOS_TURNOS);
    }
    let entrenador = '';
    try { entrenador = Session.getEffectiveUser().getEmail(); } catch (err) { entrenador = ''; }
    return turnosDelAlumno_(reservas, alumno, entrenador);
  } catch (err) {
    Logger.log(`No se pudieron leer los turnos: ${err}`);
    return null;
  }
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.accion !== 'progreso') return respuesta_({ ok: false, error: 'Acción desconocida.' });

  // La clave tiene 24 caracteres al azar (unos 2^138 combinaciones): no se puede adivinar, así que no hace falta
  // bloquear a nadie por probar claves (un bloqueo general lo podría usar cualquiera para dejar sin servicio a todos).
  const clave = String(p.clave || '');
  const alumno = /^[a-zA-Z0-9]{24}$/.test(clave) ? buscarAlumno_(clave) : null;
  if (!alumno) return respuesta_({ ok: false, error: 'El link no es válido. Pedile uno nuevo a tu entrenador.' });

  const guardada = memoriaLeer_('p_' + clave);
  if (guardada && !(p.fresco === '1' && edadEnSegundos_(guardada.actualizado) >= SEGUNDOS_MINIMOS_ENTRE_LECTURAS)) {
    const { paq, ...resto } = guardada;
    return enviar_(JSON.stringify({ ...resto, membresia: membresiaActual_(alumno), turnos: turnosDe_(alumno), ...desempaquetar_(paq) }));
  }

  const llaveHistoria = `h_${clave}_${alumno.planilla}`;
  const ahora = Date.now();
  let historiaGuardada = memoriaLeer_(llaveHistoria);
  if (!historiaGuardada || !(ahora - historiaGuardada.guardada < SEGUNDOS_HISTORIAL * 1000) || !historiaGuardada.paq) historiaGuardada = null;
  let datos;
  try {
    const previo = historiaGuardada && { hasta: historiaGuardada.hasta, ...desempaquetar_(historiaGuardada.paq) };
    datos = leerPlanilla_(SpreadsheetApp.openById(alumno.planilla), leerCatalogo_(), previo);
  } catch (err) {
    Logger.log(`No se pudo leer la planilla de ${alumno.nombre}: ${err}`);
    return respuesta_({ ok: false, error: 'No pude leer tu planilla. Avisale a tu entrenador.' });
  }
  const { semanaActual, historia, series, dias, ...resto } = datos;
  if (historia) {
    const desde = historiaGuardada ? historiaGuardada.guardada : ahora; // el vencimiento cuenta desde que se armó el historial, no desde la última visita
    memoriaGuardar_(llaveHistoria, { hasta: historia.hasta, guardada: desde, paq: empaquetar_(historia.series, historia.dias) }, SEGUNDOS_HISTORIAL - (ahora - desde) / 1000);
  }
  const respuestaAlumno = {
    ok: true, nombre: alumno.nombre, actualizado: new Date().toISOString(), ...resto,
    rutina: urlRutina_(alumno.planilla, semanaActual && semanaActual.gid), // el botón "Mi rutina": la planilla de ESTE alumno, nada más
    rutinaSemana: semanaActual ? semanaActual.n : null,
    membresia: membresiaActual_(alumno),
  };
  memoriaGuardar_('p_' + clave, { ...respuestaAlumno, paq: empaquetar_(series, dias) }, SEGUNDOS_EN_MEMORIA);
  return enviar_(JSON.stringify({ ...respuestaAlumno, turnos: turnosDe_(alumno), series, dias }));
}

/**
 * Mide cuánto tarda cada paso al leer una planilla (la tuya o la de un alumno), para saber dónde se va el tiempo,
 * y cuánto ocupa lo que se guarda en memoria (el límite de Google es 100 KB por valor).
 * Pegá el link en LINK_PARA_MEDIR (arriba, en OPCIONES), ejecutá medirTiempos y mirá Ver > Registros de ejecución.
 */
function medirTiempos(entrada) {
  const id = idDePlanilla_(entrada || LINK_PARA_MEDIR);
  if (!id) throw new Error('Pegá el link de una planilla en LINK_PARA_MEDIR, arriba, en OPCIONES.');
  const lineas = [];
  const paso = (nombre, fn) => { const t = Date.now(); const r = fn(); lineas.push(`${nombre}: ${Date.now() - t} ms`); return r; };
  const inicio = Date.now();
  const ss = paso('Abrir la planilla', () => SpreadsheetApp.openById(id));
  const hojas = paso('Listar las pestañas', () => ss.getSheets());
  paso(`Leer el nombre de ${hojas.length} pestañas`, () => hojas.map(h => h.getName()));
  const datos = paso('Lectura completa (lo que hace el dashboard)', () => leerPlanilla_(ss, leerCatalogo_()));
  lineas.push(`Series leídas: ${datos.series.length} · días tildados en el calendario: ${datos.asistencia.length}`);
  const kb = valor => `${(JSON.stringify(valor).length / 1024).toFixed(1)} KB`;
  lineas.push(`Ocupa en memoria: respuesta ${kb(empaquetar_(datos.series, datos.dias))}, historial ${datos.historia ? kb(empaquetar_(datos.historia.series, datos.historia.dias)) : 'no se guarda'} (límite 100 KB)`);
  lineas.push(`TOTAL: ${Date.now() - inicio} ms`);
  Logger.log(lineas.join('\n'));
  return lineas;
}

/** Para vos: muestra (Ver > Registros de ejecución) los próximos turnos que vería en el dashboard el alumno que pongas acá. */
function probarTurnos(nombre) {
  const quien = claveAlumno_(nombre || 'Juan Pablo Gomez');
  const a = listaAlumnos_().find(x => claveAlumno_(x.nombre) === quien);
  if (!a) { Logger.log('No encontré a "' + (nombre || 'Juan Pablo Gomez') + '" en la pestaña Alumnos (con clave y planilla).'); return null; }
  const t = turnosDe_(a);
  Logger.log(t === null ? 'No se pudo leer la planilla de turnos (mirá el error arriba).' : `${a.nombre} (${a.email || 'sin email'}): ${t.length} turno(s) → ` + t.map(x => `${x.fecha} ${x.hora}`).join(' · '));
  return t;
}
