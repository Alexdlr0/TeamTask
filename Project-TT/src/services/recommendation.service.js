
// Recomendación de responsables para una tarea (CU-06).
//
// Cada integrante recibe un puntaje con tres factores:
//   + su disponibilidad (0 a 100 puntos),
//   - su carga actual: 5 puntos por cada punto de complejidad que ya tiene
//     en tareas abiertas,
//   + 25 puntos por cada habilidad suya que aparezca en el nombre o la
//     descripción de la tarea.
// Quien tiene 0% de disponibilidad queda al final. Es una función pura:
// no consulta la base de datos, sólo ordena los datos que recibe.

const AVAILABILITY_WEIGHT = 1;
const WORKLOAD_PENALTY = 5;
const SKILL_BONUS = 25;

// Minúsculas, sin acentos y con los separadores convertidos en espacios.
// Conserva # + . / para habilidades como C#, C++, Node.js o UI/UX.
function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9#+./]+/g, ' ')
    .trim();
}

// La habilidad cuenta si aparece como palabra (o frase) completa: "SQL"
// coincide con "consultas SQL" pero no con "PostgreSQL".
function matchesSkill(normalizedText, skill) {
  const target = normalize(skill).replace(/[.]+$/, '');

  if (!target) {
    return false;
  }

  const padded = ` ${normalizedText.replace(/[.,]+(\s|$)/g, ' ')} `;

  if (padded.includes(` ${target} `)) {
    return true;
  }

  // "Node" también coincide con "Node.js" en el texto.
  return !target.includes('.') && padded.replace(/\./g, ' ').includes(` ${target} `);
}

function describe({ matchedSkills, workload, openTasks, availability }) {
  const parts = [];

  if (matchedSkills.length > 0) {
    parts.push(`sabe ${matchedSkills.join(', ')}`);
  }

  parts.push(
    openTasks === 0
      ? 'no tiene tareas abiertas'
      : `carga actual: ${workload} pts en ${openTasks} tarea(s)`
  );
  parts.push(`${availability}% disponible`);

  return parts.join(' · ');
}

/**
 * @param {{ name: string, description: string }} task
 * @param {Array<{ memberId, name, availability, workload, openTasks, skills }>} members
 * @returns {Array} integrantes ordenados del más al menos recomendado
 */
function recommend(task, members) {
  const text = normalize(`${task.name} ${task.description}`);

  return members
    .map((member) => {
      const availability = Math.round(Number(member.availability) || 0);
      const workload = Number(member.workload) || 0;
      const openTasks = Number(member.openTasks) || 0;
      const matchedSkills = (member.skills || []).filter((skill) =>
        matchesSkill(text, skill)
      );

      const score =
        availability * AVAILABILITY_WEIGHT -
        workload * WORKLOAD_PENALTY +
        matchedSkills.length * SKILL_BONUS;

      return {
        memberId: member.memberId,
        name: member.name,
        availability,
        workload,
        openTasks,
        matchedSkills,
        score,
        available: availability > 0,
        reason: describe({ matchedSkills, workload, openTasks, availability })
      };
    })
    .sort(
      (a, b) =>
        Number(b.available) - Number(a.available) ||
        b.score - a.score ||
        a.workload - b.workload ||
        a.name.localeCompare(b.name, 'es')
    );
}

module.exports = {
  normalize,
  matchesSkill,
  recommend
};
