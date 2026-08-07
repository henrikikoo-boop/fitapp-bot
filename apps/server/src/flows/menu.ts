import type { OutboundMessage } from '../messaging/types.js';
import { getLatestAnamnesis, type StudentContext } from '../repos/students.js';

export const PRODUCT_DISPLAY_NAME = 'Cadia';

export function welcome(): OutboundMessage[] {
  return [
    {
      text: [
        '👋 Olá! Sou o assistente da Cadia.',
        '',
        'Comigo você registra peso e medidas, faz check-in do dia e consulta',
        'sua dieta e seu treino — tudo por aqui mesmo.',
        '',
        '*Antes de começar, o mais importante:*',
        'Eu não sou médico, nutricionista nem educador físico, e nada do que eu',
        'mostrar aqui substitui uma consulta. Se você tem alguma condição de',
        'saúde, procure um profissional antes de mudar dieta ou treino.',
        '',
        'Seus dados ficam guardados de forma privada e são usados só para o seu',
        'acompanhamento. Você pode pedir exclusão a qualquer momento com /apagar.',
        '',
        'Topa seguir?',
      ].join('\n'),
      parseMode: 'markdown',
      buttons: [{ label: 'Aceito, vamos lá', data: 'accept:terms' }],
    },
  ];
}

export async function hasCompletedAnamnesis(studentId: string): Promise<boolean> {
  const latest = await getLatestAnamnesis(studentId);
  return Boolean(latest?.completed_at);
}

export function mainMenu(ctx: StudentContext): OutboundMessage {
  const buttons = [
    { label: '✅ Check-in', data: 'menu:checkin' },
    { label: '⚖️ Peso', data: 'menu:weight' },
    { label: '💧 Água', data: 'menu:water' },
    { label: '📏 Medidas', data: 'menu:measures' },
    { label: '🤖 Avaliação por foto', data: 'menu:assessment' },
    { label: '🍽️ Refeição por foto', data: 'menu:meal' },
    { label: '🧠 Segunda opinião', data: 'menu:opinion' },
    { label: '🔄 Coach IA', data: 'menu:adjust' },
    { label: '📥 Importar plano', data: 'menu:import' },
    { label: '🥗 Minha dieta', data: 'menu:diet' },
    { label: '🏋️ Meu treino', data: 'menu:workout' },
    { label: '📊 Progresso', data: 'menu:progress' },
    { label: '📄 Relatório PDF', data: 'menu:report' },
    { label: '🗓️ Resumo semanal', data: 'menu:weeklysummary' },
    { label: '💪 Hábitos', data: 'menu:habits' },
  ];

  return {
    text: `*${PRODUCT_DISPLAY_NAME}* — O que você quer fazer?\n\nEscolha uma opção:`,
    parseMode: 'markdown',
    buttons,
  };
}

export function helpText(ctx: StudentContext): OutboundMessage {
  const lines = [
    '*' + PRODUCT_DISPLAY_NAME + ' — comandos*',
    '/menu — abre o menu',
    '/checkin — check-in do dia',
    '/peso — registrar peso',
    '/agua — registrar água bebida hoje',
    '/medidas — registrar medidas',
    '/avaliacao — avaliação corporal por foto',
    '/refeicao — análise de refeição por foto',
    '/segundaopiniao — segunda opinião sobre seu plano',
    '/ajustar — Coach IA: nova proposta de dieta/treino ajustada aos seus registros',
    '/importar — importar um plano que você já segue (texto, foto ou PDF)',
    '/dieta — ver sua dieta',
    '/treino — ver seu treino',
    '/progresso — seu resumo de progresso',
    '/relatorio — gerar relatório em PDF do seu progresso',
    '/resumosemanal — resumo da sua semana',
    '/habitos — sua sequência de check-in, treino e água',
    '/anamnese — ver e editar sua anamnese',
    '/perfil — ver seus dados cadastrais',
    '/cancelar — sair de um fluxo',
    '/apagar — excluir seus dados',
  ];

  lines.push('/planos — ver e assinar planos');
  lines.push('/assinatura — faturas, cartão e cancelamento');

  return { text: lines.join('\n'), parseMode: 'markdown' };
}
