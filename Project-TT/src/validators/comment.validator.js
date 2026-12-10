
const MAX_COMMENT_LENGTH = 1000;

// Valida el texto de un comentario: obligatorio, máximo 1000 caracteres,
// sin espacios sobrantes al inicio o al final. Los saltos de línea se
// conservan (\r\n se guarda como \n). Devuelve { errors } o { value }.
function validateComment(body) {
  const { body: text } = body || {};

  if (typeof text !== 'string') {
    return { errors: ['Escribe el comentario (body).'] };
  }

  const clean = text.replace(/\r\n?/g, '\n').trim();

  if (!clean) {
    return { errors: ['El comentario no puede estar vacío.'] };
  }

  if (clean.length > MAX_COMMENT_LENGTH) {
    return {
      errors: [`El comentario no puede superar los ${MAX_COMMENT_LENGTH} caracteres.`]
    };
  }

  return { value: { body: clean } };
}

module.exports = {
  MAX_COMMENT_LENGTH,
  validateComment
};
