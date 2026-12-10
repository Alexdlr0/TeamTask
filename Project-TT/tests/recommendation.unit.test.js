
// Pruebas unitarias de la recomendación de responsables (función pura).

const {
  normalize,
  matchesSkill,
  recommend
} = require('../src/services/recommendation.service');

const member = (overrides) => ({
  memberId: 1,
  name: 'Ana',
  availability: 100,
  workload: 0,
  openTasks: 0,
  skills: [],
  ...overrides
});

describe('normalize', () => {
  test('quita acentos, mayúsculas y separadores, y conserva # + . /', () => {
    expect(normalize('  Diseño de API: C#, C++ y Node.js (UI/UX)! ')).toBe(
      'diseno de api c# c++ y node.js ui/ux'
    );
  });

  test('tolera valores vacíos', () => {
    expect(normalize(null)).toBe('');
    expect(normalize(undefined)).toBe('');
  });
});

describe('matchesSkill', () => {
  const text = normalize('Optimizar consultas SQL del módulo en Node.js. Revisar diseño UI/UX');

  test.each([
    ['SQL', true],
    ['sql', true],
    ['Node.js', true],
    ['UI/UX', true],
    ['Diseño UI/UX', true],
    ['Módulo', true],
    ['PostgreSQL', false],
    ['Node', true],
    ['React', false],
    ['...', false]
  ])('"%s" → %s', (skill, expected) => {
    expect(matchesSkill(text, skill)).toBe(expected);
  });

  test('no confunde una palabra contenida en otra', () => {
    expect(matchesSkill(normalize('Usar PostgreSQL'), 'SQL')).toBe(false);
    expect(matchesSkill(normalize('Programar en C#'), 'C')).toBe(false);
    expect(matchesSkill(normalize('Programar en C#'), 'C#')).toBe(true);
  });
});

describe('recommend', () => {
  const task = { name: 'Pantalla de login en React', description: 'Conectar con la API de Node.js' };

  test('prefiere a quien sabe lo que pide la tarea', () => {
    const result = recommend(task, [
      member({ memberId: 1, name: 'Ana', skills: ['SQL'] }),
      member({ memberId: 2, name: 'Beto', skills: ['React', 'Node.js'] })
    ]);

    expect(result.map((r) => r.memberId)).toEqual([2, 1]);
    expect(result[0].matchedSkills).toEqual(['React', 'Node.js']);
    expect(result[0].score).toBe(150);
    expect(result[0].reason).toBe('sabe React, Node.js · no tiene tareas abiertas · 100% disponible');
  });

  test('la carga actual y la disponibilidad restan puntos', () => {
    const result = recommend(task, [
      member({ memberId: 1, name: 'Ana', workload: 12, openTasks: 3 }),
      member({ memberId: 2, name: 'Beto', availability: 50 })
    ]);

    // Ana: 100 - 12*5 = 40; Beto: 50.
    expect(result.map((r) => [r.memberId, r.score])).toEqual([[2, 50], [1, 40]]);
    expect(result[1].reason).toBe('carga actual: 12 pts en 3 tarea(s) · 100% disponible');
  });

  test('quien tiene 0% de disponibilidad queda al final aunque sepa', () => {
    const result = recommend(task, [
      member({ memberId: 1, name: 'Ana', availability: 0, skills: ['React', 'Node.js'] }),
      member({ memberId: 2, name: 'Beto', availability: 10, workload: 10, openTasks: 2 })
    ]);

    expect(result.map((r) => r.memberId)).toEqual([2, 1]);
    expect(result[1].available).toBe(false);
  });

  test('en empate gana la menor carga y luego el nombre', () => {
    const result = recommend(task, [
      member({ memberId: 1, name: 'Carla', availability: 100, workload: 2 }),
      member({ memberId: 2, name: 'Beto', availability: 90 }),
      member({ memberId: 3, name: 'Ana', availability: 90 })
    ]);

    expect(result.map((r) => r.name)).toEqual(['Ana', 'Beto', 'Carla']);
  });

  test('tolera datos faltantes y una lista vacía', () => {
    expect(recommend(task, [])).toEqual([]);

    const [only] = recommend({ name: 'X' }, [
      { memberId: 9, name: 'Sin datos', availability: null, skills: undefined }
    ]);
    expect(only).toMatchObject({ availability: 0, workload: 0, openTasks: 0, matchedSkills: [], available: false });
  });
});
