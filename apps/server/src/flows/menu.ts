import type { OutboundMessage, ReplyButton } from '../messaging/types.js';
import { getLatestAnamnesis, type StudentContext } from '../repos/students.js';

export const PRODUCT_DISPLAY_NAME = 'Cadia';

export type MenuCategory = 'today' | 'plan' | 'progress' | 'account';

const BACK_TO_HUB: ReplyButton = { label: '⬅️ Voltar', data: 'menu:main' };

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

/** Hub principal — 4 categorias (Telegram + WhatsApp cabem bem). */
export function mainMenu(_ctx: StudentContext): OutboundMessage {
  return {
    text: `*${PRODUCT_DISPLAY_NAME}* — O que você quer fazer?`,
    parseMode: 'markdown',
    buttons: [
      { label: '📅 Hoje', data: 'menu:cat:today' },
      { label: '📋 Plano', data: 'menu:cat:plan' },
      { label: '📈 Progresso', data: 'menu:cat:progress' },
      { label: '👤 Conta', data: 'menu:cat:account' },
    ],
  };
}

export function categoryMenu(category: MenuCategory): OutboundMessage {
  switch (category) {
    case 'today':
      return {
        text: '*Hoje* — registros do dia',
        parseMode: 'markdown',
        buttons: [
          { label: '✅ Check-in', data: 'menu:checkin' },
          { label: '⚖️ Peso', data: 'menu:weight' },
          { label: '💧 Água', data: 'menu:water' },
          { label: '🏋️ Estou treinando', data: 'menu:workout_session' },
          { label: '🍽️ Registrar refeição', data: 'menu:meal' },
          BACK_TO_HUB,
        ],
      };
    case 'plan':
      return {
        text: '*Plano* — dieta, treino e Coach',
        parseMode: 'markdown',
        buttons: [
          { label: '🥗 Minha dieta', data: 'menu:diet' },
          { label: '🏋️ Meu treino', data: 'menu:workout' },
          { label: '🧠 Coach', data: 'menu:coach' },
          { label: '📥 Importar plano', data: 'menu:import' },
          BACK_TO_HUB,
        ],
      };
    case 'progress':
      return {
        text: '*Progresso* — evolução e relatórios',
        parseMode: 'markdown',
        buttons: [
          { label: '📊 Progresso', data: 'menu:progress' },
          { label: '💪 Hábitos', data: 'menu:habits' },
          { label: '🗓️ Resumo semanal', data: 'menu:weeklysummary' },
          { label: '📄 Relatório PDF', data: 'menu:report' },
          { label: '🤖 Avaliação por foto', data: 'menu:assessment' },
          { label: '📏 Medidas', data: 'menu:measures' },
          BACK_TO_HUB,
        ],
      };
    case 'account':
      return {
        text: '*Conta* — perfil e assinatura',
        parseMode: 'markdown',
        buttons: [
          { label: '👤 Perfil', data: 'menu:profile' },
          { label: '📋 Anamnese', data: 'menu:anamnesis' },
          { label: '💳 Planos', data: 'menu:products' },
          { label: '🧾 Assinatura', data: 'menu:subscription' },
          { label: '❓ Ajuda', data: 'menu:help' },
          BACK_TO_HUB,
        ],
      };
  }
}

export function parseMenuCategory(raw: string): MenuCategory | null {
  if (raw === 'today' || raw === 'plan' || raw === 'progress' || raw === 'account') return raw;
  return null;
}

export function helpText(_ctx: StudentContext): OutboundMessage {
  const lines = [
    '*' + PRODUCT_DISPLAY_NAME + ' — comandos*',
    '/menu — menu por categorias',
    '/checkin — check-in do dia',
    '/peso — registrar peso',
    '/agua — registrar água bebida hoje',
    '/treinando — registrar séries do treino de hoje',
    '/refeicao — registrar refeição (toque ou foto)',
    '/medidas — registrar medidas',
    '/avaliacao — avaliação corporal por foto',
    '/coach — revisar plano ou propor ajuste',
    '/segundaopiniao — alias: abrir Coach em modo revisar',
    '/ajustar — alias: abrir Coach em modo propor ajuste',
    '/importar — importar um plano (texto, foto ou PDF)',
    '/dieta — ver sua dieta',
    '/treino — ver seu treino',
    '/progresso — resumo de progresso',
    '/relatorio — relatório em PDF',
    '/resumosemanal — resumo da semana',
    '/habitos — sequência de check-in, treino e água',
    '/anamnese — ver e editar anamnese',
    '/perfil — dados cadastrais',
    '/cancelar — sair de um fluxo',
    '/apagar — excluir seus dados',
    '/planos — ver e assinar planos',
    '/assinatura — faturas, cartão e cancelamento',
    '/ajuda — esta lista',
  ];

  return { text: lines.join('\n'), parseMode: 'markdown' };
}
