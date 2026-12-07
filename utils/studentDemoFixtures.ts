export const STUDENT_DEMO_ROUTINE = {
    id: 'tutorial-routine',
    name: 'Hipertrofia e força · Demonstração',
    description: JSON.stringify({ duration: '50', level: 'Intermediário', frequency: '3', notes: 'Rotina de demonstração do tutorial.' }),
};

export const STUDENT_DEMO_WORKOUTS = [
    { id: 'tutorial-demo', name: 'Treino A · Superiores', description: 'Peitoral, ombros e tríceps', duration_minutes: 50 },
    { id: 'tutorial-demo-b', name: 'Treino B · Inferiores', description: 'Quadríceps e posteriores', duration_minutes: 50 },
    { id: 'tutorial-demo-c', name: 'Treino C · Costas', description: 'Costas e bíceps', duration_minutes: 50 },
];

/** Fresh objects for every mount; demo edits cannot leak to another screen/session. */
export function createStudentDemoExercises() {
    const base = {
        weight: '', reps: '', rpe: '', completed: false, rest_seconds: 60,
        weight_target: 20, reps_target: '10', rpe_target: '6', prev_log: '20kg x 10 @6',
        set_method: 'standard', execution_mode: 'standard', timer_mode: 'standard',
    };
    return [{
        id: 'tutorial-exercise', workout_item_id: 'tutorial-item',
        name: 'Supino reto com barra', exercise_type: 'reps' as const,
        muscle_group: 'chest',
        muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 },
        video_url: '/exercises/supino-reto-com-barra.gif',
        description: '## Preparação\nApoie os pés no chão e mantenha o tronco estável.\n## Execução passo a passo\nDesça a barra com controle e empurre para cima, seguindo as orientações do coach.\n## Onde sentir\nPeitoral e tríceps.\n## Erros comuns\nEvite perder o apoio dos pés ou descer sem controle.',
        notes: 'Mantenha a descida controlada e peça ajuda para posicionar a barra, se necessário.',
        feedback: '',
        sets: [
            { ...base, id: 'tutorial-warmup', type: 'warmup' },
            { ...base, id: 'tutorial-working', type: 'working', weight_target: 30, reps_target: '8-12', rpe_target: '8' },
            { ...base, id: 'tutorial-dropset', type: 'working', set_method: 'dropset', drop_count: 2, drops: [{ weight: '', reps: '', completed: false }, { weight: '', reps: '', completed: false }] },
        ],
    }];
}

export const STUDENT_DEMO_SUBSTITUTE_CATALOG = [
    {
        id: 'tutorial-exercise',
        name: 'Supino reto com barra',
        muscle_group: 'chest',
        exercise_type: 'reps' as const,
        muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 },
        video_url: '/exercises/supino-reto-com-barra.gif',
        description: 'Supino reto tradicional com barra.'
    },
    {
        id: 'tutorial-sub-halteres',
        name: 'Supino Reto - Halteres',
        muscle_group: 'chest',
        exercise_type: 'reps' as const,
        muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 },
        video_url: '/exercises/supino-reto-com-barra.gif',
        description: '## Preparação\nDeite-se no banco plano com os halteres alinhados ao peito.\n## Execução passo a passo\nEmpurre os halteres para cima mantendo os ombros encaixados.\n## Onde sentir\nPeitoral, tríceps e ombro anterior.'
    },
    {
        id: 'tutorial-sub-maquina',
        name: 'Supino Reto na Máquina Sentado - Chest Press',
        muscle_group: 'chest',
        exercise_type: 'reps' as const,
        muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 },
        video_url: '',
        description: '## Preparação\nAjuste o banco na altura do meio do peitoral.\n## Execução passo a passo\nEmpurre as manoplas até estender quase totalmente os cotovelos.'
    },
    {
        id: 'tutorial-sub-smith',
        name: 'Supino - Smith',
        muscle_group: 'chest',
        exercise_type: 'reps' as const,
        muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 },
        video_url: '',
        description: 'Supino guiado na máquina Smith.'
    }
];
