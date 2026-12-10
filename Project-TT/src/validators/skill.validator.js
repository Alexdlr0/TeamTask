
const MAX_SKILLS = 15;
const MIN_SKILL_LENGTH = 2;
const MAX_SKILL_LENGTH = 50;

// Letras (con acentos), números, espacios y los símbolos habituales en
// nombres de tecnologías: C#, C++, Node.js, UI/UX, Front-end.
const SKILL_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} .#+/-]*$/u;

// Valida la lista completa de habilidades del usuario. Quita espacios
// sobrantes y repetidos sin distinguir mayúsculas. Devuelve { errors } o
// { value } con la lista limpia (puede quedar vacía).
function validateSkills(body) {
  const { skills } = body || {};

  if (!Array.isArray(skills)) {
    return { errors: ['Envía las habilidades como una lista (skills).'] };
  }

  const errors = [];
  const clean = [];
  const seen = new Set();

  skills.forEach((skill) => {
    if (typeof skill !== 'string') {
      errors.push('Cada habilidad debe ser texto.');
      return;
    }

    const text = skill.trim().replace(/\s+/g, ' ');

    if (text.length < MIN_SKILL_LENGTH || text.length > MAX_SKILL_LENGTH) {
      errors.push(
        `Cada habilidad debe tener entre ${MIN_SKILL_LENGTH} y ${MAX_SKILL_LENGTH} caracteres.`
      );
      return;
    }

    if (!SKILL_PATTERN.test(text)) {
      errors.push(`La habilidad "${text}" tiene caracteres no permitidos.`);
      return;
    }

    const key = text.toLocaleLowerCase('es');

    if (!seen.has(key)) {
      seen.add(key);
      clean.push(text);
    }
  });

  if (clean.length > MAX_SKILLS) {
    errors.push(`Puedes registrar como máximo ${MAX_SKILLS} habilidades.`);
  }

  if (errors.length > 0) {
    return { errors: [...new Set(errors)] };
  }

  return { value: clean };
}

module.exports = {
  MAX_SKILLS,
  validateSkills
};
