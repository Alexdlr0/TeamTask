
// Valida un archivo adjunto: nombre, tamaño y tipo REAL del contenido.
// El tipo se detecta con los primeros bytes (la "firma" del archivo) y
// debe coincidir con la extensión: un .exe renombrado a .pdf se rechaza.
// Nunca se confía en el Content-Type que manda el navegador.

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_NAME_LENGTH = 150;
const MAX_ATTACHMENTS_PER_TASK = 10;

const SIGNATURES = {
  pdf: Buffer.from('%PDF-'),
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  jpg: Buffer.from([0xff, 0xd8, 0xff])
};

const TYPES = {
  pdf: { mime: 'application/pdf', matches: (data) => startsWith(data, SIGNATURES.pdf) },
  png: { mime: 'image/png', matches: (data) => startsWith(data, SIGNATURES.png) },
  jpg: { mime: 'image/jpeg', matches: (data) => startsWith(data, SIGNATURES.jpg) },
  jpeg: { mime: 'image/jpeg', matches: (data) => startsWith(data, SIGNATURES.jpg) },
  txt: { mime: 'text/plain; charset=utf-8', matches: isPlainText }
};

const ALLOWED_TEXT = 'PDF, PNG, JPG o TXT';

function startsWith(data, signature) {
  return data.length >= signature.length &&
    data.subarray(0, signature.length).equals(signature);
}

// Texto: UTF-8 válido y sin bytes nulos ni caracteres de control raros.
function isPlainText(data) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    // eslint-disable-next-line no-control-regex
    return !/[\u0000-\u0008\u000B\u000E-\u001F\u007F]/.test(text);
  } catch {
    return false;
  }
}

// Limpia el nombre: sin rutas, sin caracteres de control ni los que
// Windows no permite; espacios colapsados y máximo 150 caracteres.
function cleanFileName(raw) {
  let decoded;

  try {
    decoded = decodeURIComponent(String(raw || ''));
  } catch {
    return '';
  }

  const base = decoded.split(/[\\/]/).pop();
  // eslint-disable-next-line no-control-regex
  const safe = base.replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '').replace(/\s+/g, ' ').trim();

  if (!safe || /^\.+$/.test(safe)) return '';

  const chars = Array.from(safe);
  if (chars.length <= MAX_NAME_LENGTH) return safe;

  // Si es muy largo se recorta el nombre, pero se conserva la extensión.
  const dot = safe.lastIndexOf('.');
  const extension = dot > 0 ? safe.slice(dot) : '';
  return Array.from(safe.slice(0, safe.length - extension.length))
    .slice(0, MAX_NAME_LENGTH - Array.from(extension).length)
    .join('') + extension;
}

// Devuelve { errors } o { value: { fileName, mimeType, size, content } }.
function validateAttachment(rawName, data) {
  const fileName = cleanFileName(rawName);

  if (!fileName) {
    return { errors: ['Indica el nombre del archivo (encabezado X-File-Name).'] };
  }

  if (!Buffer.isBuffer(data) || data.length === 0) {
    return { errors: ['El archivo está vacío.'] };
  }

  if (data.length > MAX_FILE_BYTES) {
    return { errors: ['El archivo supera el máximo de 2 MB.'] };
  }

  const dot = fileName.lastIndexOf('.');
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  const type = TYPES[extension];

  if (!type) {
    return { errors: [`Sólo se permiten archivos ${ALLOWED_TEXT}.`] };
  }

  if (!type.matches(data)) {
    return {
      errors: [`El contenido del archivo no corresponde a un .${extension} válido.`]
    };
  }

  return {
    value: { fileName, mimeType: type.mime, size: data.length, content: data }
  };
}

module.exports = {
  MAX_FILE_BYTES,
  MAX_ATTACHMENTS_PER_TASK,
  cleanFileName,
  validateAttachment
};
