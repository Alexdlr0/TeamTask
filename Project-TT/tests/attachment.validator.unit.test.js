
const {
  MAX_FILE_BYTES,
  cleanFileName,
  validateAttachment
} = require('../src/validators/attachment.validator');

const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const EXE = Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1');

describe('cleanFileName', () => {
  test.each([
    ['informe.pdf', 'informe.pdf'],
    ['Diseño%20final.png', 'Diseño final.png'],
    ['C:\\Users\\ana\\notas.txt', 'notas.txt'],
    ['../../etc/passwd.txt', 'passwd.txt'],
    ['  muchos   espacios .txt ', 'muchos espacios .txt'],
    ['a<b>c:"d|e?f*.txt', 'abcdef.txt'],
    ['ren\u0000glon\n.txt', 'renglon.txt'],
    ['..', ''],
    ['%E0%A4%A', ''], // codificación inválida
    [undefined, '']
  ])('%j → %j', (input, expected) => {
    expect(cleanFileName(input)).toBe(expected);
  });

  test('recorta nombres largos conservando la extensión', () => {
    const name = cleanFileName(`${'x'.repeat(200)}.pdf`);

    expect(name).toHaveLength(150);
    expect(name.endsWith('x.pdf')).toBe(true);
  });
});

describe('validateAttachment', () => {
  test.each([
    ['reporte.pdf', PDF, 'application/pdf'],
    ['captura.PNG', PNG, 'image/png'],
    ['foto.jpg', JPG, 'image/jpeg'],
    ['foto.jpeg', JPG, 'image/jpeg'],
    ['notas.txt', Buffer.from('Hola, ¿qué tal?\r\n\tLínea 2 🚀'), 'text/plain; charset=utf-8']
  ])('acepta %s', (name, data, mime) => {
    const { value } = validateAttachment(name, data);

    expect(value).toMatchObject({ fileName: name, mimeType: mime, size: data.length });
  });

  test.each([
    ['sin nombre', '', PDF, 'nombre'],
    ['vacío', 'a.pdf', Buffer.alloc(0), 'vacío'],
    ['sin cuerpo', 'a.pdf', null, 'vacío'],
    ['demasiado grande', 'a.txt', Buffer.alloc(MAX_FILE_BYTES + 1, 0x61), '2 MB'],
    ['extensión no permitida', 'virus.exe', EXE, 'Sólo se permiten'],
    ['sin extensión', 'archivo', PDF, 'Sólo se permiten'],
    ['.exe renombrado a .pdf', 'factura.pdf', EXE, 'no corresponde'],
    ['PNG disfrazado de JPG', 'foto.jpg', PNG, 'no corresponde'],
    ['binario renombrado a .txt', 'notas.txt', EXE, 'no corresponde'],
    ['UTF-8 inválido en .txt', 'notas.txt', Buffer.from([0x61, 0xff, 0xfe]), 'no corresponde'],
    ['HTML renombrado a .png', 'x.png', Buffer.from('<script>alert(1)</script>'), 'no corresponde']
  ])('rechaza: %s', (_caso, name, data, message) => {
    const { errors } = validateAttachment(name, data);

    expect(errors[0]).toContain(message);
  });

  test('exactamente 2 MB sí se acepta', () => {
    const { value } = validateAttachment('a.txt', Buffer.alloc(MAX_FILE_BYTES, 0x61));

    expect(value.size).toBe(MAX_FILE_BYTES);
  });
});
