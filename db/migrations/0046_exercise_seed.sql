-- Etapa 5 (PLANO_MELHORIAS_UX_TRACKING.md) / Fase 2 do PLANO_CATALOGO_EXERCICIOS.md:
-- seed curado de exercícios (fonte fitapp-core). Gerado por
-- scripts/generate-exercise-seed.mjs a partir de data/exercises/fitapp-core.mjs
-- — não editar este arquivo à mão, editar o .mjs e rodar o script de novo.
--
-- Cobertura: 66 exercícios cobrindo os principais padrões de movimento
-- (agachamento, dobradiça de quadril, empurrar/puxar horizontal e vertical,
-- avanço, carregada, core, isolamento superior/inferior, cardio, mobilidade).
-- Curadoria própria (fitapp-core), não atribuída a nenhuma obra de terceiros —
-- ver nota de risco no PLANO_CATALOGO_EXERCICIOS.md §7 sobre dados de
-- fitness não poderem ser inventados sem curadoria.

insert into public.exercises (
  source_code, external_code, name, name_normalized,
  aliases, movement_pattern, equipment,
  difficulty, unilateral, compound,
  contraindication_tags, technique_requirements,
  instructions, alternatives
) values
  (
    'fitapp-core', 'back-squat', 'Agachamento livre (barra nas costas)', 'agachamento livre barra nas costas',
    array['agachamento', 'back squat'], 'squat', array['barbell', 'rack'],
    'intermediate', false, true,
    array['knee_injury'], array['coluna neutra', 'joelho alinhado com o pé'],
    'Barra apoiada no trapézio, pés na largura dos ombros. Desce controlando o quadril para trás e para baixo até a coxa paralela ao chão, sobe empurrando o chão.', array['Agachamento goblet', 'Leg press 45°']
  ),
  (
    'fitapp-core', 'front-squat', 'Agachamento frontal', 'agachamento frontal',
    array['front squat'], 'squat', array['barbell', 'rack'],
    'advanced', false, true,
    array['wrist_injury', 'knee_injury'], array['cotovelos altos', 'tronco ereto'],
    'Barra apoiada nos deltoides anteriores, cotovelos altos. Agacha mantendo o tronco mais ereto que no agachamento tradicional.', array['Agachamento livre (barra nas costas)', 'Agachamento goblet']
  ),
  (
    'fitapp-core', 'goblet-squat', 'Agachamento goblet', 'agachamento goblet',
    array['goblet squat'], 'squat', array['dumbbell', 'kettlebell'],
    'beginner', false, true,
    '{}', array['peso junto ao peito', 'coluna neutra'],
    'Segure um halter ou kettlebell junto ao peito. Agache entre as pernas mantendo o tronco ereto.', array['Agachamento livre (barra nas costas)', 'Leg press 45°']
  ),
  (
    'fitapp-core', 'leg-press', 'Leg press 45°', 'leg press 45',
    array['leg press'], 'squat', array['machine'],
    'beginner', false, true,
    array['knee_injury'], array['não travar o joelho no topo'],
    'Sentado no aparelho, empurre a plataforma estendendo os joelhos sem travá-los, controle a descida até 90°.', array['Agachamento livre (barra nas costas)', 'Agachamento hack']
  ),
  (
    'fitapp-core', 'hack-squat', 'Agachamento hack', 'agachamento hack',
    array['hack squat'], 'squat', array['machine'],
    'intermediate', false, true,
    array['knee_injury'], array['costas apoiadas'],
    'Costas apoiadas no encosto do aparelho, desce flexionando os joelhos e sobe empurrando os pés contra a plataforma.', array['Leg press 45°', 'Agachamento livre (barra nas costas)']
  ),
  (
    'fitapp-core', 'bulgarian-split-squat', 'Agachamento búlgaro', 'agachamento bulgaro',
    array['bulgarian split squat'], 'lunge', array['dumbbell', 'bench'],
    'intermediate', true, true,
    array['knee_injury'], array['tronco levemente inclinado à frente'],
    'Pé de trás apoiado num banco, desce flexionando o joelho da perna da frente até quase tocar o joelho de trás no chão.', array['Afundo caminhando', 'Subida no banco (step-up)']
  ),
  (
    'fitapp-core', 'deadlift', 'Levantamento terra', 'levantamento terra',
    array['deadlift', 'terra'], 'hinge', array['barbell'],
    'advanced', false, true,
    array['lower_back_injury'], array['coluna neutra', 'barra próxima ao corpo'],
    'Pés na largura do quadril, barra rente às canelas. Puxa mantendo a coluna neutra, estende quadril e joelho juntos.', array['Levantamento terra romeno', 'Elevação de quadril (hip thrust)']
  ),
  (
    'fitapp-core', 'romanian-deadlift', 'Levantamento terra romeno', 'levantamento terra romeno',
    array['stiff', 'rdl', 'romanian deadlift'], 'hinge', array['barbell', 'dumbbell'],
    'intermediate', false, true,
    array['lower_back_injury'], array['joelho levemente flexionado', 'quadril para trás'],
    'Joelhos levemente flexionados, empurra o quadril para trás descendo a barra rente às pernas até sentir alongar o posterior de coxa.', array['Levantamento terra', 'Good morning']
  ),
  (
    'fitapp-core', 'hip-thrust', 'Elevação de quadril (hip thrust)', 'elevacao de quadril hip thrust',
    array['hip thrust'], 'hinge', array['barbell', 'bench'],
    'beginner', false, true,
    '{}', array['queixo neutro', 'não hiperextender a lombar no topo'],
    'Costas apoiadas num banco, barra sobre o quadril. Empurra o quadril para cima até o corpo formar uma linha reta.', array['Levantamento terra romeno', 'Ponte de glúteo']
  ),
  (
    'fitapp-core', 'good-morning', 'Good morning', 'good morning',
    '{}', 'hinge', array['barbell'],
    'advanced', false, true,
    array['lower_back_injury'], array['coluna neutra', 'joelho levemente flexionado'],
    'Barra apoiada nas costas, incline o tronco à frente mantendo a coluna neutra até sentir o posterior de coxa alongar.', array['Levantamento terra romeno']
  ),
  (
    'fitapp-core', 'kettlebell-swing', 'Kettlebell swing', 'kettlebell swing',
    array['swing'], 'hinge', array['kettlebell'],
    'intermediate', false, true,
    array['lower_back_injury'], array['movimento vem do quadril, não do braço'],
    'Balance o kettlebell entre as pernas usando a extensão explosiva do quadril, braços relaxados guiando o peso até a altura do peito.', array['Elevação de quadril (hip thrust)']
  ),
  (
    'fitapp-core', 'barbell-bench-press', 'Supino reto com barra', 'supino reto com barra',
    array['supino', 'bench press'], 'horizontal_push', array['barbell', 'bench'],
    'intermediate', false, true,
    array['shoulder_injury'], array['escápulas retraídas', 'pés firmes no chão'],
    'Deitado no banco, desce a barra controlada até o peito e empurra de volta sem travar bruscamente o cotovelo.', array['Supino reto com halteres', 'Flexão de braço']
  ),
  (
    'fitapp-core', 'dumbbell-bench-press', 'Supino reto com halteres', 'supino reto com halteres',
    array['supino halteres'], 'horizontal_push', array['dumbbell', 'bench'],
    'beginner', false, true,
    array['shoulder_injury'], array['escápulas retraídas'],
    'Deitado no banco com um halter em cada mão, desce controlado até o alongamento do peito e empurra para cima.', array['Supino reto com barra', 'Flexão de braço']
  ),
  (
    'fitapp-core', 'incline-bench-press', 'Supino inclinado', 'supino inclinado',
    array['supino inclinado'], 'horizontal_push', array['barbell', 'dumbbell', 'bench'],
    'intermediate', false, true,
    array['shoulder_injury'], array['banco a 30-45°'],
    'Banco inclinado a 30-45°, mesmo movimento do supino reto, enfatizando a porção superior do peitoral.', array['Supino reto com barra']
  ),
  (
    'fitapp-core', 'push-up', 'Flexão de braço', 'flexao de braco',
    array['flexão', 'push up'], 'horizontal_push', array['bodyweight'],
    'beginner', false, true,
    array['wrist_injury'], array['corpo alinhado, sem quebrar o quadril'],
    'Mãos um pouco mais largas que os ombros, desce o corpo em linha reta até quase tocar o chão e empurra de volta.', array['Supino reto com halteres', 'Supino inclinado']
  ),
  (
    'fitapp-core', 'cable-chest-fly', 'Crucifixo no cabo', 'crucifixo no cabo',
    array['crucifixo', 'cable fly'], 'horizontal_push', array['cable'],
    'beginner', false, false,
    array['shoulder_injury'], array['cotovelo levemente flexionado'],
    'De pé entre as polias, traz os cabos à frente do peito num arco controlado, sem travar o cotovelo.', array['Supino máquina']
  ),
  (
    'fitapp-core', 'machine-chest-press', 'Supino máquina', 'supino maquina',
    array['peck deck press'], 'horizontal_push', array['machine'],
    'beginner', false, true,
    '{}', '{}',
    'Sentado no aparelho, empurra as alavancas à frente estendendo os braços sem travar o cotovelo.', array['Supino reto com halteres']
  ),
  (
    'fitapp-core', 'overhead-press-barbell', 'Desenvolvimento militar com barra', 'desenvolvimento militar com barra',
    array['desenvolvimento', 'overhead press'], 'vertical_push', array['barbell'],
    'intermediate', false, true,
    array['shoulder_injury'], array['abdômen contraído', 'não hiperestender a lombar'],
    'De pé ou sentado, empurra a barra do ombro até estender os braços acima da cabeça, sem hiperestender a lombar.', array['Desenvolvimento com halteres', 'Desenvolvimento Arnold']
  ),
  (
    'fitapp-core', 'overhead-press-dumbbell', 'Desenvolvimento com halteres', 'desenvolvimento com halteres',
    array['desenvolvimento halteres'], 'vertical_push', array['dumbbell'],
    'beginner', false, true,
    array['shoulder_injury'], array['abdômen contraído'],
    'Sentado ou de pé, empurra os halteres para cima até quase estender os cotovelos, controla a descida.', array['Desenvolvimento militar com barra', 'Desenvolvimento Arnold']
  ),
  (
    'fitapp-core', 'arnold-press', 'Desenvolvimento Arnold', 'desenvolvimento arnold',
    array['arnold press'], 'vertical_push', array['dumbbell'],
    'intermediate', false, true,
    array['shoulder_injury'], '{}',
    'Começa com os halteres à frente do peito, palmas voltadas pro corpo, roda os punhos enquanto empurra para cima.', array['Desenvolvimento com halteres']
  ),
  (
    'fitapp-core', 'pike-push-up', 'Flexão pike', 'flexao pike',
    array['pike push up'], 'vertical_push', array['bodyweight'],
    'intermediate', false, true,
    array['shoulder_injury', 'wrist_injury'], array['quadril alto, formando um V invertido'],
    'Corpo em V invertido, mãos no chão. Flexiona os cotovelos descendo a cabeça em direção ao chão e empurra de volta.', array['Desenvolvimento com halteres']
  ),
  (
    'fitapp-core', 'barbell-row', 'Remada curvada com barra', 'remada curvada com barra',
    array['remada curvada', 'barbell row'], 'horizontal_pull', array['barbell'],
    'intermediate', false, true,
    array['lower_back_injury'], array['coluna neutra', 'tronco inclinado ~45°'],
    'Tronco inclinado à frente, coluna neutra, puxa a barra em direção ao abdômen contraindo as escápulas.', array['Remada unilateral com halter', 'Remada sentada no cabo']
  ),
  (
    'fitapp-core', 'dumbbell-row', 'Remada unilateral com halter', 'remada unilateral com halter',
    array['remada halter', 'dumbbell row'], 'horizontal_pull', array['dumbbell', 'bench'],
    'beginner', true, true,
    '{}', array['coluna neutra'],
    'Um joelho e uma mão apoiados no banco, puxa o halter em direção ao quadril contraindo a escápula.', array['Remada curvada com barra', 'Remada sentada no cabo']
  ),
  (
    'fitapp-core', 'seated-cable-row', 'Remada sentada no cabo', 'remada sentada no cabo',
    array['remada baixa', 'seated row'], 'horizontal_pull', array['cable'],
    'beginner', false, true,
    '{}', array['tronco ereto, sem balançar'],
    'Sentado, puxa o cabo em direção ao abdômen mantendo o tronco ereto e contraindo as escápulas no final.', array['Remada curvada com barra', 'Remada com peito apoiado']
  ),
  (
    'fitapp-core', 'chest-supported-row', 'Remada com peito apoiado', 'remada com peito apoiado',
    array['remada cavalinho', 't-bar row'], 'horizontal_pull', array['machine', 'barbell'],
    'beginner', false, true,
    '{}', '{}',
    'Peito apoiado num banco inclinado, puxa o peso em direção ao abdômen contraindo as escápulas.', array['Remada sentada no cabo', 'Remada curvada com barra']
  ),
  (
    'fitapp-core', 'inverted-row', 'Remada invertida', 'remada invertida',
    array['inverted row', 'remada australiana'], 'horizontal_pull', array['bodyweight', 'barbell'],
    'beginner', false, true,
    '{}', array['corpo alinhado'],
    'Deitado sob uma barra fixa, corpo reto, puxa o peito em direção à barra contraindo as escápulas.', array['Remada sentada no cabo']
  ),
  (
    'fitapp-core', 'pull-up', 'Barra fixa (pronada)', 'barra fixa pronada',
    array['barra', 'pull up'], 'vertical_pull', array['bodyweight', 'bar'],
    'advanced', false, true,
    array['shoulder_injury'], array['escápulas engajadas antes de puxar'],
    'Pegada pronada mais aberta que os ombros, puxa o corpo até o queixo passar a barra e desce controlado.', array['Puxada na polia alta', 'Barra fixa assistida']
  ),
  (
    'fitapp-core', 'chin-up', 'Barra fixa (supinada)', 'barra fixa supinada',
    array['chin up'], 'vertical_pull', array['bodyweight', 'bar'],
    'advanced', false, true,
    array['shoulder_injury'], '{}',
    'Pegada supinada na largura dos ombros, puxa o corpo até o queixo passar a barra e desce controlado.', array['Barra fixa (pronada)', 'Puxada na polia alta']
  ),
  (
    'fitapp-core', 'lat-pulldown', 'Puxada na polia alta', 'puxada na polia alta',
    array['puxada', 'lat pulldown'], 'vertical_pull', array['cable'],
    'beginner', false, true,
    '{}', array['tronco levemente inclinado, sem balançar'],
    'Sentado, puxa a barra até a altura do peito contraindo as escápulas, controla a subida.', array['Barra fixa (pronada)', 'Barra fixa assistida']
  ),
  (
    'fitapp-core', 'assisted-pull-up', 'Barra fixa assistida', 'barra fixa assistida',
    array['assisted pull up'], 'vertical_pull', array['machine'],
    'beginner', false, true,
    '{}', '{}',
    'No aparelho de assistência, joelhos apoiados na plataforma, puxa o corpo até o queixo passar a barra.', array['Puxada na polia alta']
  ),
  (
    'fitapp-core', 'walking-lunge', 'Afundo caminhando', 'afundo caminhando',
    array['walking lunge', 'afundo'], 'lunge', array['bodyweight', 'dumbbell'],
    'beginner', true, true,
    array['knee_injury'], array['joelho não ultrapassa a ponta do pé'],
    'Dá um passo à frente flexionando os dois joelhos a 90°, empurra o chão para levar o outro pé à frente.', array['Agachamento búlgaro', 'Subida no banco (step-up)']
  ),
  (
    'fitapp-core', 'reverse-lunge', 'Afundo reverso', 'afundo reverso',
    array['reverse lunge'], 'lunge', array['bodyweight', 'dumbbell'],
    'beginner', true, true,
    array['knee_injury'], '{}',
    'Dá um passo para trás flexionando os dois joelhos, volta empurrando o pé de trás até a posição inicial.', array['Afundo caminhando']
  ),
  (
    'fitapp-core', 'step-up', 'Subida no banco (step-up)', 'subida no banco stepup',
    array['step up'], 'lunge', array['bodyweight', 'dumbbell', 'bench'],
    'beginner', true, true,
    array['knee_injury'], '{}',
    'Sobe num banco/caixa com uma perna, estendendo o joelho até ficar em pé sobre ele, desce controlado.', array['Afundo caminhando', 'Agachamento búlgaro']
  ),
  (
    'fitapp-core', 'farmers-carry', 'Farmer’s carry', 'farmers carry',
    array['farmers walk'], 'carry', array['dumbbell', 'kettlebell'],
    'beginner', false, true,
    '{}', array['ombros para trás', 'passos curtos e controlados'],
    'Um peso pesado em cada mão, caminha mantendo o tronco ereto e os ombros para trás pela distância/tempo definido.', '{}'
  ),
  (
    'fitapp-core', 'suitcase-carry', 'Suitcase carry', 'suitcase carry',
    '{}', 'carry', array['dumbbell', 'kettlebell'],
    'beginner', true, true,
    '{}', array['tronco reto, sem inclinar para o lado do peso'],
    'Um peso numa mão só, caminha mantendo o tronco reto sem inclinar para o lado do peso.', array['Farmer’s carry']
  ),
  (
    'fitapp-core', 'plank', 'Prancha', 'prancha',
    array['plank'], 'core', array['bodyweight'],
    'beginner', false, false,
    '{}', array['corpo alinhado, sem elevar o quadril'],
    'Apoiado nos antebraços e pontas dos pés, mantém o corpo alinhado da cabeça aos calcanhares pelo tempo definido.', array['Dead bug']
  ),
  (
    'fitapp-core', 'side-plank', 'Prancha lateral', 'prancha lateral',
    array['side plank'], 'core', array['bodyweight'],
    'beginner', true, false,
    '{}', '{}',
    'Apoiado num antebraço e na lateral do pé, mantém o quadril elevado formando uma linha reta.', array['Prancha']
  ),
  (
    'fitapp-core', 'hanging-leg-raise', 'Elevação de pernas na barra', 'elevacao de pernas na barra',
    array['hanging leg raise'], 'core', array['bar'],
    'advanced', false, false,
    array['lower_back_injury'], array['evitar balançar'],
    'Pendurado na barra, eleva as pernas estendidas ou flexionadas até a altura do quadril, controla a descida.', array['Abdominal no cabo']
  ),
  (
    'fitapp-core', 'cable-crunch', 'Abdominal no cabo', 'abdominal no cabo',
    array['cable crunch'], 'core', array['cable'],
    'beginner', false, false,
    '{}', '{}',
    'Ajoelhado de frente para a polia alta, flexiona o tronco contraindo o abdômen, sem puxar com os braços.', array['Elevação de pernas na barra']
  ),
  (
    'fitapp-core', 'russian-twist', 'Rotação russa', 'rotacao russa',
    array['russian twist'], 'core', array['bodyweight', 'dumbbell'],
    'beginner', false, false,
    array['lower_back_injury'], '{}',
    'Sentado com o tronco levemente reclinado, gira o tronco de um lado para o outro tocando o chão perto do quadril.', array['Dead bug']
  ),
  (
    'fitapp-core', 'ab-wheel-rollout', 'Rolete abdominal', 'rolete abdominal',
    array['ab wheel'], 'core', array['ab_wheel'],
    'advanced', false, false,
    array['lower_back_injury'], array['coluna neutra, sem deixar o quadril cair'],
    'Ajoelhado, segura o rolete e estende o corpo à frente mantendo a coluna neutra, volta puxando com o abdômen.', array['Prancha']
  ),
  (
    'fitapp-core', 'dead-bug', 'Dead bug', 'dead bug',
    '{}', 'core', array['bodyweight'],
    'beginner', false, false,
    '{}', array['lombar sempre em contato com o chão'],
    'Deitado, braços e pernas para cima. Estende um braço e a perna oposta ao chão mantendo a lombar apoiada, alterna.', array['Prancha']
  ),
  (
    'fitapp-core', 'barbell-curl', 'Rosca direta com barra', 'rosca direta com barra',
    array['rosca direta', 'barbell curl'], 'core', array['barbell'],
    'beginner', false, false,
    '{}', array['cotovelo fixo ao lado do corpo'],
    'Em pé, cotovelos fixos ao lado do corpo, flexiona os braços levando a barra até a altura do ombro.', array['Rosca alternada com halteres']
  ),
  (
    'fitapp-core', 'dumbbell-curl', 'Rosca alternada com halteres', 'rosca alternada com halteres',
    array['rosca alternada'], 'core', array['dumbbell'],
    'beginner', true, false,
    '{}', '{}',
    'Em pé, flexiona um braço por vez levando o halter até a altura do ombro, gira o punho no topo.', array['Rosca direta com barra', 'Rosca martelo']
  ),
  (
    'fitapp-core', 'hammer-curl', 'Rosca martelo', 'rosca martelo',
    array['hammer curl'], 'core', array['dumbbell'],
    'beginner', false, false,
    '{}', '{}',
    'Em pé, palmas voltadas uma para a outra, flexiona os braços mantendo o punho neutro.', array['Rosca alternada com halteres']
  ),
  (
    'fitapp-core', 'triceps-pushdown', 'Tríceps pulley', 'triceps pulley',
    array['tríceps corda', 'pushdown'], 'core', array['cable'],
    'beginner', false, false,
    '{}', array['cotovelo fixo ao lado do corpo'],
    'De frente para a polia alta, cotovelos fixos ao lado do corpo, estende os braços empurrando a barra/corda para baixo.', array['Tríceps testa']
  ),
  (
    'fitapp-core', 'skull-crusher', 'Tríceps testa', 'triceps testa',
    array['skull crusher', 'french press'], 'core', array['barbell', 'dumbbell', 'bench'],
    'intermediate', false, false,
    array['elbow_injury'], array['cotovelo fixo apontando para o teto'],
    'Deitado no banco, flexiona só os cotovelos descendo o peso em direção à testa, estende de volta.', array['Tríceps pulley']
  ),
  (
    'fitapp-core', 'lateral-raise', 'Elevação lateral', 'elevacao lateral',
    array['lateral raise', 'elevação lateral'], 'core', array['dumbbell'],
    'beginner', false, false,
    array['shoulder_injury'], array['cotovelo levemente flexionado', 'sem usar impulso'],
    'Em pé, eleva os halteres lateralmente até a altura do ombro, cotovelo levemente flexionado, controla a descida.', array['Crucifixo invertido']
  ),
  (
    'fitapp-core', 'rear-delt-fly', 'Crucifixo invertido', 'crucifixo invertido',
    array['rear delt fly'], 'core', array['dumbbell'],
    'beginner', false, false,
    array['shoulder_injury'], '{}',
    'Tronco inclinado à frente, eleva os halteres lateralmente contraindo as escápulas no topo.', array['Face pull']
  ),
  (
    'fitapp-core', 'face-pull', 'Face pull', 'face pull',
    '{}', 'core', array['cable'],
    'beginner', false, false,
    '{}', '{}',
    'Puxa a corda da polia alta em direção ao rosto, cotovelos altos, contraindo as escápulas.', array['Crucifixo invertido']
  ),
  (
    'fitapp-core', 'shrug', 'Encolhimento de ombros', 'encolhimento de ombros',
    array['shrug'], 'core', array['barbell', 'dumbbell'],
    'beginner', false, false,
    '{}', array['sem rodar os ombros'],
    'Em pé, segura o peso e eleva os ombros em direção às orelhas sem rodar, controla a descida.', '{}'
  ),
  (
    'fitapp-core', 'leg-extension', 'Cadeira extensora', 'cadeira extensora',
    array['leg extension'], 'core', array['machine'],
    'beginner', false, false,
    array['knee_injury'], '{}',
    'Sentado no aparelho, estende os joelhos até quase travar, controla a descida.', '{}'
  ),
  (
    'fitapp-core', 'leg-curl-lying', 'Mesa flexora', 'mesa flexora',
    array['leg curl', 'mesa flexora'], 'core', array['machine'],
    'beginner', false, false,
    array['knee_injury'], '{}',
    'Deitado de bruços no aparelho, flexiona os joelhos trazendo os calcanhares em direção ao glúteo.', array['Cadeira flexora']
  ),
  (
    'fitapp-core', 'leg-curl-seated', 'Cadeira flexora', 'cadeira flexora',
    array['seated leg curl'], 'core', array['machine'],
    'beginner', false, false,
    array['knee_injury'], '{}',
    'Sentado no aparelho, flexiona os joelhos puxando a almofada para baixo/trás.', array['Mesa flexora']
  ),
  (
    'fitapp-core', 'standing-calf-raise', 'Panturrilha em pé', 'panturrilha em pe',
    array['standing calf raise'], 'core', array['machine', 'bodyweight'],
    'beginner', false, false,
    '{}', array['amplitude completa'],
    'Em pé, eleva os calcanhares o máximo possível e desce controlado até alongar a panturrilha.', array['Panturrilha sentado']
  ),
  (
    'fitapp-core', 'seated-calf-raise', 'Panturrilha sentado', 'panturrilha sentado',
    array['seated calf raise'], 'core', array['machine'],
    'beginner', false, false,
    '{}', '{}',
    'Sentado no aparelho com os joelhos sob a almofada, eleva os calcanhares e desce controlado.', array['Panturrilha em pé']
  ),
  (
    'fitapp-core', 'hip-abduction', 'Abdução de quadril', 'abducao de quadril',
    array['hip abduction'], 'core', array['machine', 'band'],
    'beginner', false, false,
    '{}', '{}',
    'Sentado ou de pé no aparelho/banda, afasta as pernas contra a resistência, controla o retorno.', '{}'
  ),
  (
    'fitapp-core', 'hip-adduction', 'Adução de quadril', 'aducao de quadril',
    array['hip adduction'], 'core', array['machine'],
    'beginner', false, false,
    '{}', '{}',
    'Sentado no aparelho, aproxima as pernas contra a resistência, controla o retorno.', '{}'
  ),
  (
    'fitapp-core', 'glute-bridge', 'Ponte de glúteo', 'ponte de gluteo',
    array['glute bridge'], 'hinge', array['bodyweight'],
    'beginner', false, false,
    '{}', '{}',
    'Deitado, joelhos flexionados, eleva o quadril contraindo o glúteo até o corpo formar uma linha reta.', array['Elevação de quadril (hip thrust)']
  ),
  (
    'fitapp-core', 'treadmill-run', 'Corrida na esteira', 'corrida na esteira',
    array['esteira', 'corrida'], 'cardio', array['machine'],
    'beginner', false, true,
    '{}', '{}',
    'Corrida contínua ou intervalada na esteira, no ritmo/tempo definido pelo treino.', array['Bicicleta ergométrica', 'Remo ergômetro']
  ),
  (
    'fitapp-core', 'stationary-bike', 'Bicicleta ergométrica', 'bicicleta ergometrica',
    array['bike', 'bicicleta'], 'cardio', array['machine'],
    'beginner', false, true,
    array['knee_injury'], '{}',
    'Pedalada contínua ou intervalada, ajustando a resistência conforme o treino.', array['Corrida na esteira']
  ),
  (
    'fitapp-core', 'rowing-machine', 'Remo ergômetro', 'remo ergometro',
    array['remo', 'rowing machine'], 'cardio', array['machine'],
    'intermediate', false, true,
    array['lower_back_injury'], array['pernas empurram antes do tronco puxar'],
    'Sequência de empurrar com as pernas, inclinar o tronco e puxar com os braços, retornando na ordem inversa.', array['Corrida na esteira']
  ),
  (
    'fitapp-core', 'jump-rope', 'Pular corda', 'pular corda',
    array['corda', 'jump rope'], 'cardio', array['jump_rope'],
    'beginner', false, true,
    array['knee_injury'], '{}',
    'Saltos contínuos passando a corda sob os pés, no ritmo/tempo definido.', array['Corrida na esteira']
  ),
  (
    'fitapp-core', 'stair-climber', 'Escada (stair climber)', 'escada stair climber',
    array['stair climber', 'escada'], 'cardio', array['machine'],
    'beginner', false, true,
    array['knee_injury'], '{}',
    'Subida contínua no aparelho de escada, mantendo o tronco ereto sem se apoiar demais no corrimão.', array['Bicicleta ergométrica']
  ),
  (
    'fitapp-core', 'hip-flexor-stretch', 'Alongamento de flexor de quadril', 'alongamento de flexor de quadril',
    '{}', 'mobility', array['bodyweight'],
    'beginner', true, false,
    '{}', '{}',
    'Em posição de afundo baixo, empurra o quadril à frente mantendo o tronco ereto até sentir o alongamento na frente do quadril de trás.', '{}'
  ),
  (
    'fitapp-core', 'thoracic-rotation', 'Rotação torácica', 'rotacao toracica',
    '{}', 'mobility', array['bodyweight'],
    'beginner', false, false,
    '{}', '{}',
    'Em quatro apoios, leva uma mão atrás da cabeça e rotaciona o tronco abrindo o cotovelo para o teto.', '{}'
  )
on conflict (source_code, external_code) do nothing;

insert into public.exercise_muscles (exercise_id, muscle_group_id, role) values
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'back-squat'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'back-squat'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'back-squat'), 'lower_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'front-squat'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'front-squat'), 'abs', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'front-squat'), 'upper_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'goblet-squat'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'goblet-squat'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'goblet-squat'), 'abs', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'leg-press'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'leg-press'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hack-squat'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hack-squat'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'bulgarian-split-squat'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'bulgarian-split-squat'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'deadlift'), 'hamstrings', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'deadlift'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'deadlift'), 'lower_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'deadlift'), 'lats', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'romanian-deadlift'), 'hamstrings', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'romanian-deadlift'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'romanian-deadlift'), 'lower_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hip-thrust'), 'glutes', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hip-thrust'), 'hamstrings', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'good-morning'), 'hamstrings', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'good-morning'), 'lower_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'good-morning'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'kettlebell-swing'), 'glutes', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'kettlebell-swing'), 'hamstrings', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'kettlebell-swing'), 'abs', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-bench-press'), 'chest', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-bench-press'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-bench-press'), 'shoulders', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-bench-press'), 'chest', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-bench-press'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-bench-press'), 'shoulders', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'incline-bench-press'), 'chest', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'incline-bench-press'), 'shoulders', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'incline-bench-press'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'push-up'), 'chest', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'push-up'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'push-up'), 'abs', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'cable-chest-fly'), 'chest', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'machine-chest-press'), 'chest', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'machine-chest-press'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'overhead-press-barbell'), 'shoulders', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'overhead-press-barbell'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'overhead-press-barbell'), 'abs', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'overhead-press-dumbbell'), 'shoulders', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'overhead-press-dumbbell'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'arnold-press'), 'shoulders', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'arnold-press'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'pike-push-up'), 'shoulders', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'pike-push-up'), 'triceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-row'), 'upper_back', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-row'), 'lats', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-row'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-row'), 'upper_back', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-row'), 'lats', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-row'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'seated-cable-row'), 'upper_back', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'seated-cable-row'), 'lats', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'seated-cable-row'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'chest-supported-row'), 'upper_back', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'chest-supported-row'), 'lats', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'chest-supported-row'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'inverted-row'), 'upper_back', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'inverted-row'), 'lats', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'inverted-row'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'pull-up'), 'lats', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'pull-up'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'pull-up'), 'upper_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'chin-up'), 'lats', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'chin-up'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'lat-pulldown'), 'lats', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'lat-pulldown'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'lat-pulldown'), 'upper_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'assisted-pull-up'), 'lats', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'assisted-pull-up'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'walking-lunge'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'walking-lunge'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'reverse-lunge'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'reverse-lunge'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'step-up'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'step-up'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'farmers-carry'), 'forearms', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'farmers-carry'), 'abs', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'farmers-carry'), 'upper_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'suitcase-carry'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'suitcase-carry'), 'forearms', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'plank'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'plank'), 'lower_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'side-plank'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hanging-leg-raise'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hanging-leg-raise'), 'forearms', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'cable-crunch'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'russian-twist'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'ab-wheel-rollout'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'ab-wheel-rollout'), 'lower_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dead-bug'), 'abs', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-curl'), 'biceps', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'barbell-curl'), 'forearms', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-curl'), 'biceps', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'dumbbell-curl'), 'forearms', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hammer-curl'), 'forearms', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hammer-curl'), 'biceps', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'triceps-pushdown'), 'triceps', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'skull-crusher'), 'triceps', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'lateral-raise'), 'shoulders', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'rear-delt-fly'), 'shoulders', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'rear-delt-fly'), 'upper_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'face-pull'), 'shoulders', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'face-pull'), 'upper_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'shrug'), 'upper_back', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'leg-extension'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'leg-curl-lying'), 'hamstrings', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'leg-curl-seated'), 'hamstrings', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'standing-calf-raise'), 'calves', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'seated-calf-raise'), 'calves', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hip-abduction'), 'glutes', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hip-adduction'), 'adductors', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'glute-bridge'), 'glutes', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'glute-bridge'), 'hamstrings', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'treadmill-run'), 'full_body', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'stationary-bike'), 'quads', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'stationary-bike'), 'hamstrings', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'stationary-bike'), 'glutes', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'rowing-machine'), 'full_body', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'rowing-machine'), 'upper_back', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'rowing-machine'), 'quads', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'jump-rope'), 'calves', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'jump-rope'), 'full_body', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'stair-climber'), 'glutes', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'stair-climber'), 'quads', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'stair-climber'), 'calves', 'secondary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'hip-flexor-stretch'), 'glutes', 'primary'),
  ((select id from public.exercises where source_code = 'fitapp-core' and external_code = 'thoracic-rotation'), 'upper_back', 'primary')
on conflict (exercise_id, muscle_group_id, role) do nothing;
